# What the Rust engine cannot do yet

One place for the gaps, so the next stage starts from the truth rather than from the CHANGELOG. Everything
here is measured against the reference engine in `src/`, not against an ideal.

## Running a program

- `moss-rs program.moss` runs a source file through the tree-walking path, and that path does not have the
  host: no `read_file`, no `http_get`, no `base64_encode`, no `serve`. The way to run a program with the host
  is the bytecode the compiler writes:

  ```
  node bin/moss.js bytecode program.moss > program.json
  moss-rs --bytecode program.json
  ```

  This is the one gap that surprises people, because the source path looks like it should work.

## Modules

- `import "pkg:owner/repo/lib/thing"` is not resolved here: the Rust engine reads modules by path. The
  reference resolves `pkg:` imports through `moss_modules/` after `moss get`.
- An import is a `map<any>` in both engines, so a typed function that comes from another module is not
  checked at the call site. A wrong argument type inside the module is still caught when the module is
  checked.

## The server

- One port per program. A second `serve()` call is refused with a clear error rather than served.
- TLS on the server side comes from files and one certificate: `serve_tls(port, handler, cert, key)`. There is
  no automatic certificate renewal, no SNI with more than one certificate, and no client certificates.
- No streaming, no server-sent events, no websockets, and no request size or time limit: a handler that never
  returns holds its worker for ever.
- The pool is threads with a separate machine and heap each, so a global counter is not shared between them.

## Compression

- `inflate` reads all three block types and is complete.
- `deflate` and `deflate_raw` write dynamic Huffman blocks over a search of up to twenty-four earlier
  positions, with a fixed block as the fallback when it is smaller or when the codes would need more than
  fifteen bits. On the texts the tests use they pack to the same size as zlib: 123 against 125 bytes for a
  repeated sentence, 164 against 166 for twenty kilobytes of it. A pathological input that overflows the
  fifteen-bit limit loses compression rather than correctness.

## Error positions

- A runtime error and a compile-time error both name the file, the line and the column, including inside an
  imported module.
- The Rust tree keeps positions on statements, not on expressions, so a checker mistake points at the
  statement it is in where the reference points at the expression. The line matches; the column can differ.
- The bytecode path (`moss-rs --bytecode`) still has the line but neither the column nor the file, because the
  bytecode carries no file name.

## The checker

- The Rust checker refuses the same programs the reference refuses, with the same reasons, but not yet with
  the line number in the message.

## Depth

- Recursion runs on the Rust stack. A moss recursion deep enough to exhaust it fails as a host stack overflow
  rather than as a moss error with a line, which is what the JavaScript machine gives.

## The browser

- The wasm build is the language and the compiler only: no files, no http, no serve. It is also the one build
  with no dependencies at all, since rustls is gated to the native targets.
