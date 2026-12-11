package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestFileSaveRoundTrip(t *testing.T) {
	s, root := newTestServer(t)
	abs := filepath.Join(root, "main.go")
	st, err := os.Stat(abs)
	if err != nil {
		t.Fatal(err)
	}

	code, body := postJSON(t, s, "/api/file/save", map[string]any{
		"path":    "main.go",
		"content": "package main\n\n// edited\nfunc main() {}\n",
		"mtime":   st.ModTime().UnixMilli(),
		"size":    st.Size(),
	})
	if code != 200 {
		t.Fatalf("save status %d body %v", code, body)
	}
	if body["ok"] != true {
		t.Fatalf("save body %v", body)
	}

	got, err := os.ReadFile(abs)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "package main\n\n// edited\nfunc main() {}\n" {
		t.Fatalf("file content = %q", got)
	}

	// Original permissions are preserved.
	newSt, _ := os.Stat(abs)
	if newSt.Mode().Perm() != st.Mode().Perm() {
		t.Errorf("mode = %v, want %v", newSt.Mode().Perm(), st.Mode().Perm())
	}
}

func TestFileSaveConflictOnStaleToken(t *testing.T) {
	s, root := newTestServer(t)
	abs := filepath.Join(root, "main.go")

	// Stale mtime/size (zero) never matches the real file.
	code, body := postJSON(t, s, "/api/file/save", map[string]any{
		"path":    "main.go",
		"content": "package main\n",
		"mtime":   int64(1),
		"size":    int64(1),
	})
	if code != 409 {
		t.Fatalf("status %d, want 409 (%v)", code, body)
	}
	if body["content"] == nil {
		t.Errorf("409 body missing current content: %v", body)
	}

	// The file on disk must be untouched.
	got, _ := os.ReadFile(abs)
	if string(got) == "package main\n" {
		t.Fatalf("stale save was applied despite conflict")
	}
}

func TestFileSaveRejectsPathTraversal(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/save", map[string]any{
		"path":    "../outside.go",
		"content": "package main\n",
	})
	if code != 400 {
		t.Fatalf("status %d, want 400 (%v)", code, body)
	}
}

func TestFileSaveRejectsSymlinkEscape(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	target := filepath.Join(outside, "secret.txt")
	if err := os.WriteFile(target, []byte("shh\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "escape")
	if err := os.Symlink(outside, link); err != nil {
		t.Skipf("symlinks unsupported: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "keep.go"), []byte("package main\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	ix := NewIndex(root)
	ix.Build()
	s := NewServer(ix)

	code, body := postJSON(t, s, "/api/file/save", map[string]any{
		"path":    "escape/secret.txt",
		"content": "pwned\n",
	})
	if code != 400 {
		t.Fatalf("status %d, want 400 (%v)", code, body)
	}
	got, err := os.ReadFile(target)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != "shh\n" {
		t.Fatalf("symlink escape wrote through: %q", got)
	}
}

func TestFileSaveRejectsOversizedContent(t *testing.T) {
	s, _ := newTestServer(t)
	big := make([]byte, maxEditBytes+1)
	for i := range big {
		big[i] = 'a'
	}
	code, body := postJSON(t, s, "/api/file/save", map[string]any{
		"path":    "main.go",
		"content": string(big),
	})
	if code != 413 {
		t.Fatalf("status %d, want 413 (%v)", code, body)
	}
}

func TestFileSaveRejectsBinaryContent(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/save", map[string]any{
		"path":    "main.go",
		"content": "package main\x00binary",
	})
	if code != 413 {
		t.Fatalf("status %d, want 413 (%v)", code, body)
	}
}

func TestFileSaveRequiresLocalPost(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := get(t, s, "/api/file/save?path=main.go")
	if code != 405 {
		t.Fatalf("status %d, want 405 (%v)", code, body)
	}
}

func TestFileRenameRoundTrip(t *testing.T) {
	s, root := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/rename", map[string]any{
		"path": "greet.go", "newPath": "hello/greet.go",
	})
	if code != 200 {
		t.Fatalf("rename status %d (%v)", code, body)
	}
	if _, err := os.Stat(filepath.Join(root, "hello", "greet.go")); err != nil {
		t.Fatalf("renamed file missing: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "greet.go")); !os.IsNotExist(err) {
		t.Fatalf("old path still exists: err=%v", err)
	}
}

func TestFileRenameRejectsExistingDestination(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/rename", map[string]any{
		"path": "greet.go", "newPath": "main.go",
	})
	if code != 409 {
		t.Fatalf("status %d, want 409 (%v)", code, body)
	}
}

func TestFileRenameRejectsPathTraversal(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/rename", map[string]any{
		"path": "greet.go", "newPath": "../outside.go",
	})
	if code != 400 {
		t.Fatalf("status %d, want 400 (%v)", code, body)
	}
}

func TestHighlightTokenisesPostedContent(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := postJSON(t, s, "/api/highlight", map[string]any{
		"path":    "scratch.go",
		"content": "package main\n\nfunc main() {}\n",
	})
	if code != 200 {
		t.Fatalf("status %d (%v)", code, body)
	}
	// newDoc splits on "\n", so a trailing newline yields a final empty line,
	// same as every other path through Doc (Total counts that entry too).
	lines, ok := body["lines"].([]any)
	if !ok || len(lines) != 4 {
		t.Fatalf("lines = %v, want 4 entries", body["lines"])
	}
	if body["lang"] != "Go" {
		t.Errorf("lang = %v, want Go", body["lang"])
	}
	joined := ""
	for _, l := range lines {
		joined += l.(string)
	}
	if !strings.Contains(joined, `<i class=`) {
		t.Errorf("expected highlighted token markup in %v", lines)
	}
}

func TestHighlightNeverTouchesDisk(t *testing.T) {
	s, root := newTestServer(t)
	code, _ := postJSON(t, s, "/api/highlight", map[string]any{
		"path":    "main.go",
		"content": "package main\n\n// not on disk\n",
	})
	if code != 200 {
		t.Fatalf("status %d", code)
	}
	got, err := os.ReadFile(filepath.Join(root, "main.go"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(got), "not on disk") {
		t.Fatalf("highlight endpoint wrote to disk: %q", got)
	}
}

func TestHighlightRejectsOversizedContent(t *testing.T) {
	s, _ := newTestServer(t)
	big := make([]byte, maxLiveHighlightBytes+1)
	for i := range big {
		big[i] = 'a'
	}
	code, body := postJSON(t, s, "/api/highlight", map[string]any{
		"path": "main.go", "content": string(big),
	})
	if code != 413 {
		t.Fatalf("status %d, want 413 (%v)", code, body)
	}
}

func TestHighlightRequiresLocalPost(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := get(t, s, "/api/highlight?path=main.go")
	if code != 405 {
		t.Fatalf("status %d, want 405 (%v)", code, body)
	}
}

func TestFileCreateMakesEmptyFileAndParents(t *testing.T) {
	s, root := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/create", map[string]any{"path": "notes/todo.md"})
	if code != 200 {
		t.Fatalf("create status %d (%v)", code, body)
	}
	if body["path"] != "notes/todo.md" {
		t.Fatalf("create path = %v", body["path"])
	}
	st, err := os.Stat(filepath.Join(root, "notes", "todo.md"))
	if err != nil {
		t.Fatalf("created file missing: %v", err)
	}
	if !st.Mode().IsRegular() || st.Size() != 0 {
		t.Fatalf("created file mode=%v size=%d, want empty regular file", st.Mode(), st.Size())
	}
}

func TestFileCreateRefusesExistingPath(t *testing.T) {
	s, root := newTestServer(t)
	before, err := os.ReadFile(filepath.Join(root, "main.go"))
	if err != nil {
		t.Fatal(err)
	}
	code, body := postJSON(t, s, "/api/file/create", map[string]any{"path": "main.go"})
	if code != 409 {
		t.Fatalf("status %d, want 409 (%v)", code, body)
	}
	after, _ := os.ReadFile(filepath.Join(root, "main.go"))
	if string(after) != string(before) {
		t.Fatalf("existing file was modified by create")
	}
	// A folder at the path is also refused, not replaced.
	code, _ = postJSON(t, s, "/api/file/create", map[string]any{"path": "sub"})
	if code != 409 {
		t.Fatalf("folder collision status %d, want 409", code)
	}
}

func TestFileCreateRejectsBadPaths(t *testing.T) {
	s, _ := newTestServer(t)
	for _, p := range []string{"", ".", "/", "../outside.go", "a/../../outside.go"} {
		code, body := postJSON(t, s, "/api/file/create", map[string]any{"path": p})
		if code != 400 {
			t.Errorf("path %q: status %d, want 400 (%v)", p, code, body)
		}
	}
}

func TestFileCreateRequiresLocalPost(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := get(t, s, "/api/file/create?path=new.go")
	if code != 405 {
		t.Fatalf("status %d, want 405 (%v)", code, body)
	}
}

func TestFileDeleteRemovesFile(t *testing.T) {
	s, root := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/delete", map[string]any{"path": "greet.go"})
	if code != 200 {
		t.Fatalf("delete status %d (%v)", code, body)
	}
	if body["dir"] != false {
		t.Fatalf("dir = %v, want false", body["dir"])
	}
	if _, err := os.Stat(filepath.Join(root, "greet.go")); !os.IsNotExist(err) {
		t.Fatalf("file still there: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "main.go")); err != nil {
		t.Fatalf("unrelated file removed: %v", err)
	}
}

func TestFileDeleteRemovesFolderAndContents(t *testing.T) {
	s, root := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/delete", map[string]any{"path": "sub"})
	if code != 200 {
		t.Fatalf("delete status %d (%v)", code, body)
	}
	if body["dir"] != true {
		t.Fatalf("dir = %v, want true", body["dir"])
	}
	if _, err := os.Stat(filepath.Join(root, "sub")); !os.IsNotExist(err) {
		t.Fatalf("folder still there: %v", err)
	}
}

func TestFileDeleteMissingPathIs404(t *testing.T) {
	s, _ := newTestServer(t)
	code, body := postJSON(t, s, "/api/file/delete", map[string]any{"path": "nope.go"})
	if code != 404 {
		t.Fatalf("status %d, want 404 (%v)", code, body)
	}
}

func TestFileDeleteRejectsBadPaths(t *testing.T) {
	s, root := newTestServer(t)
	outside := filepath.Join(filepath.Dir(root), "outside-delete.txt")
	if err := os.WriteFile(outside, []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Remove(outside) })
	for _, p := range []string{"", ".", "/", "../outside-delete.txt", "sub/../../outside-delete.txt"} {
		code, body := postJSON(t, s, "/api/file/delete", map[string]any{"path": p})
		if code != 400 {
			t.Errorf("path %q: status %d, want 400 (%v)", p, code, body)
		}
	}
	if _, err := os.Stat(outside); err != nil {
		t.Fatalf("file outside the workspace was removed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "main.go")); err != nil {
		t.Fatalf("workspace file removed by a rejected request: %v", err)
	}
}

func TestFileDeleteRemovesSymlinkNotTarget(t *testing.T) {
	s, root := newTestServer(t)
	outsideDir := t.TempDir()
	target := filepath.Join(outsideDir, "keep.txt")
	if err := os.WriteFile(target, []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(root, "sub", "link.txt")
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	code, body := postJSON(t, s, "/api/file/delete", map[string]any{"path": "sub/link.txt"})
	if code != 200 {
		t.Fatalf("delete status %d (%v)", code, body)
	}
	if _, err := os.Lstat(link); !os.IsNotExist(err) {
		t.Fatalf("symlink still there: %v", err)
	}
	if _, err := os.Stat(target); err != nil {
		t.Fatalf("symlink target was removed: %v", err)
	}
}

func TestFileDeleteRequiresLocalPost(t *testing.T) {
	s, root := newTestServer(t)
	code, body := get(t, s, "/api/file/delete?path=main.go")
	if code != 405 {
		t.Fatalf("status %d, want 405 (%v)", code, body)
	}
	if _, err := os.Stat(filepath.Join(root, "main.go")); err != nil {
		t.Fatalf("file removed by a GET: %v", err)
	}
}

func TestFileDeleteRefusesPathThroughSymlinkedFolder(t *testing.T) {
	s, root := newTestServer(t)
	outsideDir := t.TempDir()
	target := filepath.Join(outsideDir, "keep.txt")
	if err := os.WriteFile(target, []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outsideDir, filepath.Join(root, "ext")); err != nil {
		t.Skipf("symlinks unavailable: %v", err)
	}
	code, body := postJSON(t, s, "/api/file/delete", map[string]any{"path": "ext/keep.txt"})
	if code != 400 {
		t.Fatalf("status %d, want 400 (%v)", code, body)
	}
	if _, err := os.Stat(target); err != nil {
		t.Fatalf("file outside the workspace was removed: %v", err)
	}
}
