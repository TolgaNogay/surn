package mail

import (
	"context"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
)

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestSyncDKIMWritesMatchingKeyAndReloads(t *testing.T) {
	var calls []string
	client := &http.Client{Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
		calls = append(calls, r.URL.Path)
		if r.URL.Path == "/api/settings" {
			body, _ := io.ReadAll(r.Body)
			for _, part := range []string{"rsa-example.com", "surn", "PRIVATE KEY", "auth.dkim.sign"} {
				if !strings.Contains(string(body), part) {
					t.Fatalf("missing %s in DKIM settings", part)
				}
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("{}")), Header: make(http.Header)}, nil
	})}
	if err := SyncDKIM(t.Context(), client, "secret", "example.com", "surn", []byte("PRIVATE KEY")); err != nil {
		t.Fatal(err)
	}
	if len(calls) != 2 || calls[0] != "/api/settings" || calls[1] != "/api/reload" {
		t.Fatalf("unexpected calls: %v", calls)
	}
}

type fakeResolver struct {
	hosts map[string][]string
	mxs   map[string][]*net.MX
	txts  map[string][]string
}

func (f fakeResolver) LookupHost(_ context.Context, host string) ([]string, error) {
	return f.hosts[host], nil
}
func (f fakeResolver) LookupMX(_ context.Context, name string) ([]*net.MX, error) {
	return f.mxs[name], nil
}
func (f fakeResolver) LookupTXT(_ context.Context, name string) ([]string, error) {
	return f.txts[name], nil
}

func TestGenerateDKIMAndVerifyDNS(t *testing.T) {
	pub, priv, err := GenerateDKIM()
	if err != nil {
		t.Fatal(err)
	}
	if pub == "" || len(priv) == 0 {
		t.Fatal("expected non-empty DKIM keypair")
	}

	r := fakeResolver{
		hosts: map[string][]string{"mail.example.com": {"1.2.3.4"}},
		mxs:   map[string][]*net.MX{"example.com": {{Host: "mail.example.com.", Pref: 10}}},
		txts: map[string][]string{
			"example.com":                 {"v=spf1 mx a ~all"},
			"surn._domainkey.example.com": {"v=DKIM1; k=rsa; p=" + pub},
			"_dmarc.example.com":          {"v=DMARC1; p=quarantine;"},
		},
	}

	recs, allOK := VerifyDomainDNS(t.Context(), r, "example.com", "mail.example.com", "surn", pub, "1.2.3.4")
	if !allOK {
		t.Fatalf("expected all DNS records verified, got: %+v", recs)
	}

	// Missing DKIM record should fail verification while keeping other records verified.
	delete(r.txts, "surn._domainkey.example.com")
	recs2, allOK2 := VerifyDomainDNS(t.Context(), r, "example.com", "mail.example.com", "surn", pub, "1.2.3.4")
	if allOK2 {
		t.Fatal("expected verification to fail when DKIM is missing")
	}
	if !recs2[0].Verified || !recs2[1].Verified || recs2[3].Verified {
		t.Fatalf("unexpected verification flags: %+v", recs2)
	}
	if !strings.Contains(recs2[3].Value, pub) {
		t.Fatalf("expected DKIM record value to contain pubkey")
	}
}

func TestDockerObjectMissing(t *testing.T) {
	for _, msg := range []string{
		"docker network: Error response from daemon: network surn-mail-net not found",
		"docker network: Error: No such network: surn-mail-net",
	} {
		if !dockerObjectMissing(msg, "network", "surn-mail-net") {
			t.Errorf("missing network not recognized: %s", msg)
		}
	}
	for _, msg := range []string{"network other not found", "docker: executable file not found", "permission denied"} {
		if dockerObjectMissing(msg, "network", "surn-mail-net") {
			t.Errorf("unexpected missing network: %s", msg)
		}
	}
}
