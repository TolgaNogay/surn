// Package backup runs hot SQLite snapshots, cron schedule matching, S3 uploads, and retention pruning.
package backup

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"surn/internal/auth"
	"surn/internal/store"
)

var runMu sync.Mutex

// S3Config holds connection settings for an S3-compatible object storage bucket.
type S3Config struct {
	Endpoint       string
	Region         string
	Bucket         string
	Prefix         string
	AccessKey      string
	SecretKey      string
	ForcePathStyle bool
}

// Hooks overrides external S3 network calls in tests.
type Hooks struct {
	Client     *http.Client
	S3Tester   func(context.Context, S3Config) error
	S3Uploader func(context.Context, S3Config, string, string) error
	S3Deleter  func(context.Context, S3Config, string) error
}

// ValidCron reports whether expr is a valid 5-field cron expression or standard @alias.
func ValidCron(expr string) bool {
	_, err := parseCron(expr)
	return err == nil
}

// CronMatches reports whether the local/zone timestamp matches expr at minute granularity.
func CronMatches(expr string, t time.Time) (bool, error) {
	fields, err := parseCron(expr)
	if err != nil {
		return false, err
	}
	if !fields[0][t.Minute()] || !fields[1][t.Hour()] || !fields[3][int(t.Month())] {
		return false, nil
	}
	domStar := len(fields[2]) == 31
	dowStar := len(fields[4]) == 7
	domMatch := fields[2][t.Day()]
	dowMatch := fields[4][int(t.Weekday())]
	if domStar && dowStar {
		return true, nil
	}
	if domStar {
		return dowMatch, nil
	}
	if dowStar {
		return domMatch, nil
	}
	return domMatch || dowMatch, nil
}

var cronAliases = map[string]string{
	"@yearly":   "0 0 1 1 *",
	"@annually": "0 0 1 1 *",
	"@monthly":  "0 0 1 * *",
	"@weekly":   "0 0 * * 0",
	"@daily":    "0 0 * * *",
	"@midnight": "0 0 * * *",
	"@hourly":   "0 * * * *",
}

func parseCron(expr string) ([5]map[int]bool, error) {
	var out [5]map[int]bool
	raw := strings.TrimSpace(expr)
	if alias, ok := cronAliases[strings.ToLower(raw)]; ok {
		raw = alias
	}
	parts := strings.Fields(raw)
	if len(parts) != 5 {
		return out, errors.New("expected 5 cron fields")
	}
	bounds := [5][2]int{{0, 59}, {0, 23}, {1, 31}, {1, 12}, {0, 7}}
	for i, part := range parts {
		m, err := parseCronField(part, bounds[i][0], bounds[i][1], i == 4)
		if err != nil {
			return out, err
		}
		out[i] = m
	}
	return out, nil
}

func parseCronField(part string, minVal, maxVal int, wrapSunday bool) (map[int]bool, error) {
	out := make(map[int]bool)
	for _, token := range strings.Split(part, ",") {
		if token == "" {
			return nil, errors.New("empty cron token")
		}
		rangePart := token
		step := 1
		if slash := strings.IndexByte(token, '/'); slash >= 0 {
			rangePart = token[:slash]
			s, err := strconv.Atoi(token[slash+1:])
			if err != nil || s <= 0 {
				return nil, errors.New("invalid cron step")
			}
			step = s
		}
		lo, hi := minVal, maxVal
		if rangePart != "*" {
			if dash := strings.IndexByte(rangePart, '-'); dash >= 0 {
				a, err1 := strconv.Atoi(rangePart[:dash])
				b, err2 := strconv.Atoi(rangePart[dash+1:])
				if err1 != nil || err2 != nil || a < minVal || b > maxVal || a > b {
					return nil, errors.New("invalid cron range")
				}
				lo, hi = a, b
			} else {
				v, err := strconv.Atoi(rangePart)
				if err != nil || v < minVal || v > maxVal {
					return nil, errors.New("invalid cron value")
				}
				lo, hi = v, v
				if step > 1 {
					hi = maxVal
				}
			}
		}
		for v := lo; v <= hi; v += step {
			norm := v
			if wrapSunday && norm == 7 {
				norm = 0
			}
			out[norm] = true
		}
	}
	return out, nil
}

// RunLoop runs scheduled database backups every minute until ctx is canceled.
func RunLoop(ctx context.Context, st *store.Store, dataDir string) {
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	lastMinute := ""
	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			cfg, err := st.BackupSettings(ctx)
			if err != nil || !cfg.Enabled {
				continue
			}
			loc := time.UTC
			if cfg.Timezone != "" {
				if l, err := time.LoadLocation(cfg.Timezone); err == nil {
					loc = l
				}
			}
			localNow := now.In(loc)
			minuteKey := localNow.Format("2006-01-02T15:04")
			if minuteKey == lastMinute {
				continue
			}
			matched, err := CronMatches(cfg.Frequency, localNow)
			if err != nil || !matched {
				continue
			}
			lastMinute = minuteKey
			if _, err := RunOnce(ctx, st, dataDir, Hooks{}); err != nil && !errors.Is(err, context.Canceled) {
				log.Printf("backup run failed: %v", err)
			}
		}
	}
}

// RunOnce creates an atomic SQLite snapshot, optionally uploads it to S3, and prunes old backups per retention policy.
func RunOnce(ctx context.Context, st *store.Store, dataDir string, hooks Hooks) (store.BackupExecution, error) {
	runMu.Lock()
	defer runMu.Unlock()

	cfg, err := st.BackupSettings(ctx)
	if err != nil {
		return store.BackupExecution{}, err
	}
	backupsDir := filepath.Join(dataDir, "backups")
	if err := os.MkdirAll(backupsDir, 0o700); err != nil {
		return store.BackupExecution{}, err
	}

	started := time.Now().UTC()
	archive := fmt.Sprintf("surn-db-%s-%s.db", started.Format("20060102-150405"), randomHex(4))
	destPath := filepath.Join(backupsDir, archive)

	execID, err := st.CreateBackupExecution(ctx, store.BackupExecution{
		Status:       "running",
		DatabaseName: "surn",
		Archive:      archive,
		LocalPath:    archive,
		StartedAt:    started.Unix(),
	})
	if err != nil {
		return store.BackupExecution{}, err
	}

	timeout := time.Duration(cfg.TimeoutSec) * time.Second
	if timeout <= 0 {
		timeout = time.Hour
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	var sizeBytes int64
	var localAvail, s3Avail bool
	var s3Key, errMsg string
	status := "success"

	if err := st.VacuumInto(runCtx, destPath); err != nil {
		status = "failed"
		errMsg = err.Error()
		_ = os.Remove(destPath)
	} else {
		if chmodErr := os.Chmod(destPath, 0o600); chmodErr != nil {
			status = "failed"
			errMsg = chmodErr.Error()
			_ = os.Remove(destPath)
		} else if info, statErr := os.Stat(destPath); statErr == nil {
			sizeBytes = info.Size()
			localAvail = true
		} else {
			status = "failed"
			errMsg = statErr.Error()
			_ = os.Remove(destPath)
		}
	}

	if status == "success" && cfg.S3Enabled && cfg.S3Validated && len(cfg.SealedS3Secret) > 0 {
		secret, unsealErr := auth.Unseal(dataDir, "backup:s3", cfg.SealedS3Secret)
		if unsealErr != nil {
			status = "failed"
			errMsg = unsealErr.Error()
		} else {
			s3Cfg := S3Config{
				Endpoint:       cfg.S3Endpoint,
				Region:         cfg.S3Region,
				Bucket:         cfg.S3Bucket,
				Prefix:         cfg.S3Prefix,
				AccessKey:      cfg.S3AccessKey,
				SecretKey:      string(secret),
				ForcePathStyle: cfg.S3ForcePathStyle,
			}
			key := archive
			if trimmed := strings.Trim(cfg.S3Prefix, "/"); trimmed != "" {
				key = path.Join(trimmed, archive)
			}
			upFn := hooks.S3Uploader
			if upFn == nil {
				upFn = func(c context.Context, s3c S3Config, k, fp string) error {
					return UploadS3(c, hooks.Client, s3c, k, fp)
				}
			}
			if upErr := upFn(runCtx, s3Cfg, key, destPath); upErr != nil {
				status = "failed"
				errMsg = upErr.Error()
			} else {
				s3Avail = true
				s3Key = key
			}
		}
	}

	finished := time.Now().UTC()
	durMs := finished.Sub(started).Milliseconds()
	if durMs < 1 {
		durMs = 1
	}
	if err := st.FinishBackupExecution(ctx, execID, status, sizeBytes, durMs, localAvail, s3Avail, s3Key, errMsg, finished); err != nil {
		return store.BackupExecution{}, err
	}

	if status == "success" {
		if err := EnforceRetention(ctx, st, dataDir, cfg, finished, hooks); err != nil {
			log.Printf("backup retention failed: %v", err)
		}
	}

	return st.BackupExecution(ctx, execID)
}

// EnforceRetention removes local and S3 archives that exceed configured count, age, or storage limits.
func EnforceRetention(ctx context.Context, st *store.Store, dataDir string, cfg store.BackupSettings, now time.Time, hooks Hooks) error {
	items, err := st.ActiveBackupExecutions(ctx)
	if err != nil {
		return err
	}
	sort.SliceStable(items, func(i, j int) bool {
		if items[i].StartedAt == items[j].StartedAt {
			return items[i].ID > items[j].ID
		}
		return items[i].StartedAt > items[j].StartedAt
	})

	var s3Cfg S3Config
	var hasS3 bool
	if len(cfg.SealedS3Secret) > 0 && cfg.S3Endpoint != "" && cfg.S3Bucket != "" {
		if secret, err := auth.Unseal(dataDir, "backup:s3", cfg.SealedS3Secret); err == nil {
			hasS3 = true
			s3Cfg = S3Config{
				Endpoint:       cfg.S3Endpoint,
				Region:         cfg.S3Region,
				Bucket:         cfg.S3Bucket,
				Prefix:         cfg.S3Prefix,
				AccessKey:      cfg.S3AccessKey,
				SecretKey:      string(secret),
				ForcePathStyle: cfg.S3ForcePathStyle,
			}
		}
	}

	localCount := 0
	var localBytes int64
	s3Count := 0
	var s3Bytes int64
	var pruneErrors []error
	localMaxBytes := int64(cfg.LocalMaxStorageGB) << 30
	s3MaxBytes := int64(cfg.S3MaxStorageGB) << 30

	for _, item := range items {
		localAvail := item.LocalAvailable
		s3Avail := item.S3Available

		if localAvail {
			localCount++
			expired := cfg.LocalDaysToKeep > 0 && now.Sub(time.Unix(item.StartedAt, 0)) > time.Duration(cfg.LocalDaysToKeep)*24*time.Hour
			overCount := cfg.LocalBackupsToKeep > 0 && localCount > cfg.LocalBackupsToKeep
			overBytes := localMaxBytes > 0 && localBytes+item.SizeBytes > localMaxBytes && localCount > 1
			if expired || overCount || overBytes {
				p, removeErr := SafeLocalPath(dataDir, item.LocalPath)
				if removeErr == nil {
					removeErr = os.Remove(p)
					if errors.Is(removeErr, os.ErrNotExist) {
						removeErr = nil
					}
				}
				if removeErr != nil {
					pruneErrors = append(pruneErrors, fmt.Errorf("remove local backup %d: %w", item.ID, removeErr))
					localBytes += item.SizeBytes
				} else {
					localAvail = false
				}
			} else {
				localBytes += item.SizeBytes
			}
		}

		if s3Avail {
			s3Count++
			expired := cfg.S3DaysToKeep > 0 && now.Sub(time.Unix(item.StartedAt, 0)) > time.Duration(cfg.S3DaysToKeep)*24*time.Hour
			overCount := cfg.S3BackupsToKeep > 0 && s3Count > cfg.S3BackupsToKeep
			overBytes := s3MaxBytes > 0 && s3Bytes+item.SizeBytes > s3MaxBytes && s3Count > 1
			if expired || overCount || overBytes {
				var deleteErr error
				if item.S3Key == "" {
					deleteErr = errors.New("S3 backup has no object key")
				} else if !hasS3 && hooks.S3Deleter == nil {
					deleteErr = errors.New("S3 credentials are unavailable for retention")
				} else {
					delFn := hooks.S3Deleter
					if delFn == nil {
						delFn = func(c context.Context, s3c S3Config, k string) error {
							return DeleteS3(c, hooks.Client, s3c, k)
						}
					}
					deleteErr = delFn(ctx, s3Cfg, item.S3Key)
				}
				if deleteErr != nil {
					pruneErrors = append(pruneErrors, fmt.Errorf("remove S3 backup %d: %w", item.ID, deleteErr))
					s3Bytes += item.SizeBytes
				} else {
					s3Avail = false
				}
			} else {
				s3Bytes += item.SizeBytes
			}
		}

		if localAvail != item.LocalAvailable || s3Avail != item.S3Available {
			if err := st.UpdateExecutionAvailability(ctx, item.ID, localAvail, s3Avail); err != nil {
				pruneErrors = append(pruneErrors, fmt.Errorf("update backup %d retention state: %w", item.ID, err))
			}
		}
	}
	return errors.Join(pruneErrors...)
}

// SafeLocalPath resolves an archive filename inside <dataDir>/backups and rejects traversal attempts.
func SafeLocalPath(dataDir, archive string) (string, error) {
	base := filepath.Base(archive)
	if archive == "" || base != archive || base == "." || base == ".." {
		return "", errors.New("invalid backup path")
	}
	root := filepath.Clean(filepath.Join(dataDir, "backups"))
	full := filepath.Join(root, base)
	if !strings.HasPrefix(full, root+string(filepath.Separator)) {
		return "", errors.New("invalid backup path")
	}
	return full, nil
}

// TestS3 verifies S3 bucket reachability and credentials using a SigV4 HEAD request.
func TestS3(ctx context.Context, client *http.Client, cfg S3Config) error {
	req, err := buildS3Request(ctx, http.MethodHead, cfg, "", nil, 0)
	if err != nil {
		return err
	}
	resp, err := doS3(client, req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("s3 head status %d", resp.StatusCode)
	}
	return nil
}

// UploadS3 uploads a backup file to S3 using SigV4 PUT Object.
func UploadS3(ctx context.Context, client *http.Client, cfg S3Config, key, filePath string) error {
	f, err := os.Open(filePath)
	if err != nil {
		return err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return err
	}
	req, err := buildS3Request(ctx, http.MethodPut, cfg, key, f, info.Size())
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/octet-stream")
	resp, err := doS3(client, req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("s3 put status %d", resp.StatusCode)
	}
	return nil
}

// DeleteS3 removes an object from S3 using SigV4 DELETE Object.
func DeleteS3(ctx context.Context, client *http.Client, cfg S3Config, key string) error {
	req, err := buildS3Request(ctx, http.MethodDelete, cfg, key, nil, 0)
	if err != nil {
		return err
	}
	resp, err := doS3(client, req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 4096))
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("s3 delete status %d", resp.StatusCode)
	}
	return nil
}

func doS3(client *http.Client, req *http.Request) (*http.Response, error) {
	if client == nil {
		client = &http.Client{Timeout: 30 * time.Second}
	}
	return client.Do(req)
}

func buildS3Request(ctx context.Context, method string, cfg S3Config, key string, body io.Reader, size int64) (*http.Request, error) {
	u, err := url.Parse(strings.TrimRight(strings.TrimSpace(cfg.Endpoint), "/"))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, errors.New("invalid s3 endpoint")
	}
	bucket := strings.Trim(cfg.Bucket, "/")
	if bucket == "" {
		return nil, errors.New("missing s3 bucket")
	}
	region := strings.TrimSpace(cfg.Region)
	if region == "" {
		region = "us-east-1"
	}
	cleanKey := strings.TrimLeft(key, "/")
	basePath := strings.TrimRight(u.Path, "/")
	if cfg.ForcePathStyle {
		u.Path = basePath + "/" + bucket
		if cleanKey != "" {
			u.Path += "/" + cleanKey
		}
	} else {
		u.Host = bucket + "." + u.Host
		u.Path = basePath + "/"
		if cleanKey != "" {
			u.Path += cleanKey
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, u.String(), body)
	if err != nil {
		return nil, err
	}
	if body != nil && size >= 0 {
		req.ContentLength = size
	}
	signS3V4(req, cfg.AccessKey, cfg.SecretKey, region, time.Now().UTC())
	return req, nil
}

func signS3V4(req *http.Request, accessKey, secretKey, region string, now time.Time) {
	amzDate := now.Format("20060102T150405Z")
	dateStamp := now.Format("20060102")
	payloadHash := "UNSIGNED-PAYLOAD"

	req.Header.Set("Host", req.URL.Host)
	req.Header.Set("X-Amz-Date", amzDate)
	req.Header.Set("X-Amz-Content-Sha256", payloadHash)

	canonicalURI := req.URL.EscapedPath()
	if canonicalURI == "" {
		canonicalURI = "/"
	}
	canonicalHeaders := fmt.Sprintf("host:%s\nx-amz-content-sha256:%s\nx-amz-date:%s\n", req.URL.Host, payloadHash, amzDate)
	signedHeaders := "host;x-amz-content-sha256;x-amz-date"
	canonicalRequest := strings.Join([]string{
		req.Method,
		canonicalURI,
		req.URL.RawQuery,
		canonicalHeaders,
		signedHeaders,
		payloadHash,
	}, "\n")

	sum := sha256.Sum256([]byte(canonicalRequest))
	scope := fmt.Sprintf("%s/%s/s3/aws4_request", dateStamp, region)
	stringToSign := strings.Join([]string{
		"AWS4-HMAC-SHA256",
		amzDate,
		scope,
		hex.EncodeToString(sum[:]),
	}, "\n")

	kDate := hmacSHA256([]byte("AWS4"+secretKey), dateStamp)
	kRegion := hmacSHA256(kDate, region)
	kService := hmacSHA256(kRegion, "s3")
	kSigning := hmacSHA256(kService, "aws4_request")
	sig := hex.EncodeToString(hmacSHA256(kSigning, stringToSign))

	req.Header.Set("Authorization", fmt.Sprintf(
		"AWS4-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s",
		accessKey, scope, signedHeaders, sig,
	))
}

func hmacSHA256(key []byte, data string) []byte {
	mac := hmac.New(sha256.New, key)
	_, _ = mac.Write([]byte(data))
	return mac.Sum(nil)
}

func randomHex(bytesLen int) string {
	b := make([]byte, bytesLen)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}
