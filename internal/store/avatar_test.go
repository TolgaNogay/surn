package store

import (
	"context"
	"errors"
	"testing"
)

func TestAvatar(t *testing.T) {
	ctx := context.Background()
	s, _ := openTemp(t)
	if err := s.SetAvatar(ctx, "a1", []byte("photo")); !errors.Is(err, ErrNotFound) {
		t.Errorf("without admin: %v, want ErrNotFound", err)
	}
	mustCreate(t, s)
	if _, err := s.Avatar(ctx); !errors.Is(err, ErrNotFound) {
		t.Errorf("no photo yet: %v, want ErrNotFound", err)
	}
	for _, c := range []struct{ id, photo string }{{"a1", "photo"}, {"b2", "other"}} {
		if err := s.SetAvatar(ctx, c.id, []byte(c.photo)); err != nil {
			t.Fatal(err)
		}
		got, err := s.Avatar(ctx)
		if a, _ := s.Admin(ctx); err != nil || string(got) != c.photo || a.AvatarID != c.id {
			t.Errorf("avatar = %q id %q, %v, want %+v", got, a.AvatarID, err, c)
		}
	}
	if err := s.SetAvatar(ctx, "", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Avatar(ctx); !errors.Is(err, ErrNotFound) {
		t.Errorf("after removal: %v, want ErrNotFound", err)
	}
}
