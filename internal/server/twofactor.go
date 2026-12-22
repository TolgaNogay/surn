package server

import (
	"context"
	"errors"
	"log"
	"net/http"
	"strings"
	"time"

	"surn/internal/auth"
	"surn/internal/problem"
	"surn/internal/store"
)

const (
	totpLabel = "totp"
	// codeKey counts wrong codes from all addresses together. Only someone who
	// already has the password gets that far, and could otherwise guess from many places.
	codeKey = "code"
)

func (s *server) twoFactor(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	tf, err := s.store.TwoFactor(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"enabled": tf.Secret != nil, "recoveryCodes": tf.RecoveryCodes})
}

// setupTwoFactor only suggests a secret. Nothing is stored until a code proves that the app has it.
func (s *server) setupTwoFactor(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	admin, err := s.store.Admin(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	secret := auth.NewTOTPSecret()
	writeJSON(w, http.StatusOK, map[string]string{"secret": secret, "uri": auth.TOTPURI(secret, admin.Username)})
}

func (s *server) enableTwoFactor(w http.ResponseWriter, r *http.Request) {
	session, ok := s.session(w, r)
	if !ok {
		return
	}
	var in struct{ Secret, Password, Code string }
	if !s.readJSON(w, r, &in) {
		return
	}
	secret, err := auth.DecodeTOTPSecret(in.Secret)
	if err != nil {
		writeError(w, http.StatusBadRequest, problem.SecretInvalid)
		return
	}
	if !s.confirmPassword(w, r, in.Password) {
		return
	}
	step, ok := auth.CheckTOTP(secret, withoutSpaces(in.Code), time.Now())
	if !ok {
		fieldError(w, "code", problem.AppCodeWrong)
		return
	}
	sealed, err := auth.Seal(s.dataDir, totpLabel, secret)
	if err != nil {
		internalError(w, r, err)
		return
	}
	codes := auth.NewRecoveryCodes()
	hashes := make([][]byte, len(codes))
	for i, code := range codes {
		hashes[i] = auth.HashRecoveryCode(code)
	}
	switch err := s.store.EnableTwoFactor(r.Context(), sealed, step, hashes, session); {
	case errors.Is(err, store.ErrTwoFactorOn):
		writeError(w, http.StatusConflict, problem.TwoFactorOn)
		return
	case err != nil:
		internalError(w, r, err)
		return
	}
	s.audit(r, "2fa.enable", "", "")
	log.Printf("two-factor login enabled from %s", s.clientKey(r))
	writeJSON(w, http.StatusOK, map[string]any{"recoveryCodes": codes})
}

func (s *server) disableTwoFactor(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	team, err := s.store.TeamSettings(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	if team.TwoFactorPolicy == "required" {
		writeError(w, http.StatusConflict, problem.TwoFactorPolicyActive)
		return
	}
	var in struct{ Password, Code string }
	if !s.readJSON(w, r, &in) || !s.confirmPassword(w, r, in.Password) {
		return
	}
	tf, err := s.store.TwoFactor(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	if tf.Secret != nil {
		switch result, err := s.useCode(w, r.Context(), tf.Secret, in.Code); {
		case err != nil:
			internalError(w, r, err)
			return
		case result == codeBlocked:
			return
		case result == codeWrong:
			fieldError(w, "code", problem.CodeWrong)
			return
		}
	}
	if err := s.store.DisableTwoFactor(r.Context()); err != nil {
		internalError(w, r, err)
		return
	}
	s.audit(r, "2fa.disable", "", "")
	log.Printf("two-factor login disabled from %s", s.clientKey(r))
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

// confirmPassword asks a signed-in user for the password again, so that an open
// browser is not enough to change how people sign in. It answers the request on failure.
func (s *server) confirmPassword(w http.ResponseWriter, r *http.Request, password string) bool {
	key := s.clientKey(r)
	if !attempt(w, s.logins, key) {
		return false
	}
	admin, err := s.store.Admin(r.Context())
	if err != nil {
		internalError(w, r, err)
		return false
	}
	if len(password) > 1024 || !s.passwordMatches(admin.PasswordHash, password) {
		log.Printf("wrong password in settings from %s", key)
		fieldError(w, "password", problem.PasswordWrong)
		return false
	}
	s.logins.Reset(key)
	return true
}

type codeResult int

const (
	codeWrong codeResult = iota
	codeRight
	codeBlocked // too many wrong codes, the request is answered
)

// useCode accepts the code in the authenticator app or a recovery code, each only once.
func (s *server) useCode(w http.ResponseWriter, ctx context.Context, sealed []byte, code string) (codeResult, error) {
	if !attempt(w, s.codes, codeKey) {
		return codeBlocked, nil
	}
	var ok bool
	var err error
	if code = withoutSpaces(code); len(code) == 6 {
		var secret []byte
		if secret, err = auth.Unseal(s.dataDir, totpLabel, sealed); err != nil {
			return codeWrong, err
		}
		var step int64
		if step, ok = auth.CheckTOTP(secret, code, time.Now()); ok {
			ok, err = s.store.UseTOTPStep(ctx, step)
		}
	} else {
		ok, err = s.store.UseRecoveryCode(ctx, auth.HashRecoveryCode(code))
	}
	if err != nil || !ok {
		return codeWrong, err
	}
	s.codes.Reset(codeKey)
	return codeRight, nil
}

func withoutSpaces(s string) string { return strings.Join(strings.Fields(s), "") }
