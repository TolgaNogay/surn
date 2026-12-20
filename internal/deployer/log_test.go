package deployer

import (
	"fmt"
	"os"
	"strings"
	"testing"
)

func TestLogIsPlainText(t *testing.T) {
	t.Parallel()
	d := New(nil, nil, nil, t.TempDir(), Usual)
	l, err := d.createLog(1)
	if err != nil {
		t.Fatal(err)
	}
	fmt.Fprint(l, "\x1b[1;32mgre", "en\x1b[0m\n10%\r50%\r100%\r\nbad \xff byte\n\x1b]0;title\x07ok\nend ş")
	l.Close()
	want := "green\n100%\nbad \uFFFD byte\nok\nend ş\n"
	if text, next, err := d.Log(1, 0); err != nil || text != want || next != int64(len(want)) {
		t.Errorf("%q, %d, %v", text, next, err)
	}
	// Cut in the middle of ş, the rest comes next time.
	os.WriteFile(d.logPath(2), []byte("a\xc5"), 0o600)
	if text, next, _ := d.Log(2, 0); text != "a" || next != 1 {
		t.Errorf("%q, %d", text, next)
	}
	if text, next, err := d.Log(1, 500); text != "" || next != 500 || err != nil {
		t.Errorf("after the end: %q, %d, %v", text, next, err)
	}
	if text, next, err := d.Log(3, 0); text != "" || next != 0 || err != nil {
		t.Errorf("without a log: %q, %d, %v", text, next, err)
	}
}

func TestLogHasALimit(t *testing.T) {
	t.Parallel()
	d := New(nil, nil, nil, t.TempDir(), Usual)
	l, _ := d.createLog(1)
	line := strings.Repeat("x", 1<<20)
	for range 10 {
		fmt.Fprintln(l, line)
	}
	l.Close()
	info, _ := os.Stat(d.logPath(1))
	if info.Size() > maxLog+1<<20 {
		t.Errorf("size = %d", info.Size())
	}
	if text, _, _ := d.Log(1, info.Size()-100); !strings.HasSuffix(text, "left out.\n") {
		t.Errorf("end = %q", text)
	}
}

func TestLogMasksSecrets(t *testing.T) {
	t.Parallel()
	d := New(nil, nil, nil, t.TempDir(), Usual)
	l, _ := d.createLog(1)
	l.setSecrets([]string{"secret-long-token", "secret", "ab"})
	fmt.Fprintln(l, "using secret-long-token and secret and ab")
	l.Close()
	text, _, err := d.Log(1, 0)
	if err != nil {
		t.Fatal(err)
	}
	want := "using •••••••• and •••••••• and ab\n"
	if text != want {
		t.Errorf("got %q, want %q", text, want)
	}
}
