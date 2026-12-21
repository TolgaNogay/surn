package server

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"image/jpeg"
	"io"
	"net/http"
	"time"

	"surn/internal/problem"
	"surn/internal/store"
)

const (
	maxAvatarBytes = 1 << 20
	maxAvatarSide  = 512 // the panel sends 256, already cut square
)

func (s *server) avatar(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	photo, err := s.store.Avatar(r.Context())
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, problem.PhotoMissing)
		return
	}
	if err != nil {
		internalError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "private, no-cache")
	w.Write(photo)
}

func (s *server) setAvatar(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); !ok {
		return
	}
	id, body, ok := s.readCleanedPhoto(w, r)
	if !ok {
		return
	}
	s.saveAvatar(w, r, id, body)
}

func (s *server) readCleanedPhoto(w http.ResponseWriter, r *http.Request) (string, []byte, bool) {
	if r.Header.Get("Content-Type") != "image/jpeg" {
		writeError(w, http.StatusUnsupportedMediaType, problem.PhotoNotJPEG)
		return "", nil, false
	}
	conn := http.NewResponseController(w)
	conn.SetReadDeadline(time.Now().Add(s.bodyTimeout))
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxAvatarBytes))
	if err == nil {
		conn.SetReadDeadline(time.Time{})
		body, err = cleanPhoto(body)
	}
	if err != nil {
		writeError(w, http.StatusBadRequest, problem.PhotoUnreadable)
		return "", nil, false
	}
	sum := sha256.Sum256(body)
	return hex.EncodeToString(sum[:8]), body, true
}

func (s *server) deleteAvatar(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.session(w, r); ok {
		s.saveAvatar(w, r, "", nil)
	}
}

func (s *server) saveAvatar(w http.ResponseWriter, r *http.Request, id string, photo []byte) {
	if err := s.store.SetAvatar(r.Context(), id, photo); err != nil {
		internalError(w, r, err)
		return
	}
	admin, err := s.store.Admin(r.Context())
	if err != nil {
		internalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, userOf(admin))
}

// cleanPhoto writes the picture anew, so that nothing else in the file, like
// the place it was taken or a hidden script, is kept.
func cleanPhoto(data []byte) ([]byte, error) {
	size, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if size.Width > maxAvatarSide || size.Height > maxAvatarSide {
		return nil, errors.New("photo is too large") // checked first, as decoding needs memory for every pixel
	}
	img, err := jpeg.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	err = jpeg.Encode(&out, img, &jpeg.Options{Quality: 90})
	return out.Bytes(), err
}
