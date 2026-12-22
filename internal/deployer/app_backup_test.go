package deployer

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"io"
	"testing"
)

func testVolumeArchive(t *testing.T, headers ...tar.Header) []byte {
	t.Helper()
	var b bytes.Buffer
	gz := gzip.NewWriter(&b)
	tw := tar.NewWriter(gz)
	for _, h := range headers {
		if err := tw.WriteHeader(&h); err != nil {
			t.Fatal(err)
		}
	}
	if err := tw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := gz.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func TestValidateVolumeArchive(t *testing.T) {
	good := testVolumeArchive(t, tar.Header{Name: "./", Typeflag: tar.TypeDir, Mode: 0755}, tar.Header{Name: "./data.db", Mode: 0600, Typeflag: tar.TypeReg})
	if err := validateVolumeArchive(t.Context(), bytes.NewReader(good)); err != nil {
		t.Fatal(err)
	}
	for _, h := range []tar.Header{
		{Name: "../../etc/passwd", Typeflag: tar.TypeReg},
		{Name: "/etc/passwd", Typeflag: tar.TypeReg},
		{Name: "link", Typeflag: tar.TypeSymlink, Linkname: "/etc"},
		{Name: "dir/link", Typeflag: tar.TypeSymlink, Linkname: "../../etc"},
		{Name: "link", Typeflag: tar.TypeLink, Linkname: "../../etc/passwd"},
		{Name: "socket", Typeflag: tar.TypeFifo},
	} {
		t.Run(h.Name+string(h.Typeflag), func(t *testing.T) {
			if err := validateVolumeArchive(t.Context(), bytes.NewReader(testVolumeArchive(t, h))); err == nil {
				t.Fatal("unsafe archive accepted")
			}
		})
	}
	for _, data := range [][]byte{nil, []byte("not gzip"), good[:len(good)-4]} {
		if err := validateVolumeArchive(t.Context(), bytes.NewReader(data)); err == nil {
			t.Fatal("corrupt archive accepted")
		}
	}
	chain := testVolumeArchive(t,
		tar.Header{Name: "a", Typeflag: tar.TypeSymlink, Linkname: "."},
		tar.Header{Name: "a/b", Typeflag: tar.TypeSymlink, Linkname: ".."},
		tar.Header{Name: "b/dev/file", Typeflag: tar.TypeReg},
	)
	if err := validateVolumeArchive(t.Context(), bytes.NewReader(chain)); err == nil {
		t.Fatal("symlink ancestor accepted")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := validateVolumeArchive(ctx, bytes.NewReader(good)); err == nil {
		t.Fatal("cancellation ignored")
	}
}

func TestArchiveLimit(t *testing.T) {
	w := archiveLimit{out: io.Discard, remaining: 4}
	if _, err := w.Write([]byte("12345")); err == nil {
		t.Fatal("limit ignored")
	}
	if n, err := w.Write([]byte("1234")); n != 4 || err != nil {
		t.Fatal(n, err)
	}
}
