# Changes

## Unreleased

**one implementation for the builtins, so a resolved name runs**

- The previous merge made the table one place, and left the implementations in two. `vm.rs` kept its own
  dispatcher with a subset and answered `moss-rs does not know bytes_from_codes yet` for everything outside
  it, which is a worse error than the `undefined name` it replaced: the name resolves, so the program is
  accepted and then refused at the call. The bytecode engine now hands every builtin to `call_builtin` in
  `engine.rs`, with no subset and no such answer on the native build.
- The browser build keeps the small dispatcher, because it compiles without `engine.rs` and its http, file
  and TLS code. That is stated as what it is: the browser build answers for the pure-language builtins and
  says it does not know the rest.
- `examples/hashes.moss` is back and prints both digests on both engines, and `test/rust.test.js` compares
  the two outputs, so "the Rust engine has working bytes" is now a thing CI proves rather than a claim in a
  README. `test/rust-builtins.test.js` also checks that the native dispatcher hands every name on and has no
  "does not know" answer of its own.
- Still missing: errors raised from a builtin on the bytecode path say `at line 0`, because that dispatcher
  is called without a line; and `rust/Cargo.lock` still needs a `cargo build` somewhere to pick up the
  `sha2` and `sha1` entries.

**one builtin table, and the Rust engine gets its bytes back**

- The Rust engine kept three lists of builtin names: `BUILTINS` in `engine.rs`, which the engine dispatches
  on, `is_builtin` and `builtin_name` in `vm.rs`, which the bytecode resolver read, and `builtin_types` in
  `checker.rs`. They disagreed. The checker knew 38 of the 87 names, so `bytes_from_codes` and 48 others
  were reported as `undefined name` by a program that the engine could have run, and `builtin_name` ended
  in `_ => "len"`, which would quietly turn an unknown name into `len` rather than say so.
- Now there is one list. `BUILTINS` is the table, the resolver reads it through `builtin_name`, and the
  checker fills in any name it has no precise type for from the same table, so a builtin cannot exist in one
  place and not another. The `_ => "len"` fallback is gone with the second list.
- `test/rust-builtins.test.js` is the test that would have caught this: it reads the table, fails if any name
  in it has no arm in `call_builtin`, and, when the Rust binary is built, runs `print type(NAME)` for every
  name and fails if the engine cannot resolve it.
- Not fixed in this merge, and it is the next one: the table is now one, but the *implementations* are still
  two. `call_builtin` in `engine.rs` has an arm for all 87 names; `Machine::builtin` in `vm.rs` has a subset
  and answers `moss-rs does not know bytes_from_codes yet` for the rest, and the tree-walking path reaches it
  too. So a name resolves now and can still fail to run, which is a smaller lie than before and still a lie.
  The example that printed both digests on both engines is not in this merge for that reason.
- Still missing here: `rust/Cargo.lock` is not regenerated, because this machine has no Rust toolchain. It
  gains the `sha2` and `sha1` entries on the next `cargo build`, and CI does not build with `--locked`.

**sha256 and sha1 as host builtins on both engines**

- `sha256(bytes)` and `sha1(bytes)` give the digest back as bytes, 32 octets and 20: `node:crypto` on the
  JavaScript machine and the `sha2` crate on the Rust engine, with signatures in the checker so typed code
  can call them, and the same two signatures are in the self-hosted checker in `selfhost/checker.moss` so a
  moss program that uses them checks the same on both sides. The split is deliberate and is the decision it was asked for: protocol crypto is written in
  moss because writing it is the exercise, and bulk file hashing goes through the host primitive because no
  interpreter should hash a gigabyte in its own arithmetic.
- `test/fixtures/hash_builtin_check.moss` with `test/hash-builtin.test.js` runs the builtin and the moss
  library side by side on the same six inputs, empty, `abc` and the padding boundaries at 55, 56, 64 and
  1000 bytes, and holds both to `node:crypto`. A builtin that drifted from `lib/sha256.moss` fails a test
  rather than being noticed later. The example that printed both digests on both engines is gone again: it
  needed `bytes_from_codes` on the Rust engine, and that name is not reachable there, which is the next point.
- Found on the way, and written down rather than fixed here: the Rust engine keeps two lists of builtin
  names, `BUILTINS` in `engine.rs` and `is_builtin` in `vm.rs`, and they disagree. Names implemented in the
  engine are missing from the resolver's list, so `bytes_from_text` and its neighbours are reported as
  undefined on the Rust engine even though the code is there. The README now says so. Making the two lists
  one is its own change, and it is the one that makes the Rust engine's `sha256` and `sha1` reachable at all:
  they are implemented and compiled, and no moss program can call them until the resolver knows the names.
- Still missing here: `rust/Cargo.lock` is not regenerated, because this machine has no Rust toolchain, so
  the lock gains the `sha2` entry on the next `cargo build`. CI does not build with `--locked`, so nothing
  breaks in the meantime.

**sha1 in moss itself**

- `lib/sha1.moss`: `digest(bytes)` and `digest_bytes(value)`, with `rotl` exported. It reuses the word
  helpers and the padding from `lib/sha256.moss` instead of repeating them, and picks the round function
  and round constant by round number through `round_f` and `round_k`.
- `test/fixtures/sha1_check.moss` with `test/sha1.test.js`: the empty message, `abc`, the 56-byte two-block
  message from FIPS 180-4, the padding boundaries at 55, 56 and 64 bytes, a 1000-byte pattern, the `bytes`
  wrapper and `rotl`, all against `node:crypto`.
- The one rough edge, written down rather than hidden: the word helpers live in `lib/sha256.moss` and sha1
  imports them, which is the wrong home for them. They move to a `lib/words.moss` of their own when the
  next thing needs them.

**sha256 in moss itself**

- `lib/sha256.moss`: the full hash over lists of octets, with `digest(bytes)`, `digest_bytes(value)` for a
  `bytes` value, and the word helpers it is built from (`xor32`, `and32`, `not32`, `rotr`, `shr`) exported
  so the next stage can reuse them. moss has no bitwise operators, so a word is a number and the exclusive
  or goes through a 16x16 nibble table built at load; `and32` follows from `xor32` because
  `a + b = xor(a, b) + 2 * and(a, b)`.
- `test/fixtures/sha256_check.moss` with `test/sha256.test.js` checks the empty message, `abc`, the 56-byte
  two-block message from FIPS 180-4, the padding boundaries at 55, 56 and 64 bytes, a 1000-byte pattern, and
  the word helpers, all against `node:crypto`.
- The round constants and the eight starting words are computed from the first 64 primes with integer roots
  rather than typed from memory, so a mistyped digit is not a thing that can happen here.
- Still missing: sha1, which the MTProto handshake also needs; and the cost is honest but real, since this
  is arithmetic rather than word instructions. It is fine for the sizes the protocol hashes (a key exchange
  and a 256-byte auth key) and it is not how a two-gigabyte file should be hashed, which is a separate
  decision for the file stage.

**Big integers, and a modular power that survives a 2048-bit prime**

- `lib/bignum.moss` is arbitrary-precision integer arithmetic written in moss itself: a value is a list of
  26-bit limbs in base 2^26, and `from_bytes`, `to_bytes`, `from_number`, `compare`, `add`, `subtract`,
  `multiply`, `shift_mod` and `modpow` are exact where a double would have dropped the low bits. `modpow`
  works in Montgomery form and returns `ok(...)` for an odd modulus, `err("modpow needs an odd modulus")`
  for an even one.
- `test/fixtures/bignum_check.moss` and `test/bignum.test.js` hold it to a BigInt reference: a sweep of
  sizes across the limb boundaries from 5 to 40 bytes, a 256-bit modulus with a 256-bit exponent, a
  2048-bit modulus with a 256-bit exponent, and the 2048-bit MODP group from RFC 3526 section 3.
- Two faults found and fixed while building it, both now covered by vectors: the exponent bit scan walked
  the limbs from the most significant down but treated the first bit it pushed as the least significant bit
  of the whole number, so any exponent wider than one limb used only its top limb (`7^67108864 mod
  999999937` came out as `7`, and `7^999999936` as a wrong value instead of `1`); and the first 2048-bit
  vector in the fixture carried a 251-byte modulus that had lost five bytes on the way in, which read as an
  arithmetic fault until the vector itself was checked.
- Measured on the JavaScript machine: a 2048-bit modulus raised to a 256-bit exponent takes 8.5 seconds and
  270 million steps; the same modulus with a full 2048-bit exponent takes 62 seconds and about 1.1 billion
  steps, so it needs a raised step budget. `examples/big_numbers.moss` runs it on both engines.
- Still missing: no modular inverse, no constant-time guarantee (the exponent scan and the multiply both
  leak timing), and no windowed exponentiation, which is the obvious next cut in cost.

**A compile-time error says where it happened too**

- Every compile-time message now names the file, the line and the column, on both engines and in the
  self-hosted checker: `argument 1 of f wants number and is given string at lib/text.moss:4:7`. The lexer,
  the parser, the checker, the compiler and the module loader all build their message through one formatter,
  and the file is filled in by whoever knows it, so a message stays `at line 4` only where no column exists.
- The self-hosted side moved with it rather than after it: `selfhost/parser.moss` puts a column on every node
  and its AST still matches the reference exactly across every source in the repo, `selfhost/checker.moss`
  formats `file:line:column` from the file it is given, `selfhost/lexer.moss` and `selfhost/modules.moss` name
  the file in their errors too, and `selfhost/compile.moss` and `selfhost/check.moss` pass it in.
- The Rust engine's parser, lexer and checker report the same shape with the file: a parser now knows which
  file it is reading, and the checker is told which module it is checking.
- `test/positions.test.js` and the checker comparisons hold both engines to the same text; the self-hosted
  parser comparison now includes columns instead of stripping them.
- Still missing, and written down in `rust/LIMITS.md`: the Rust checker points at the statement a mistake is
  in, where the reference points at the expression, because the Rust tree keeps positions on statements only;
  and the bytecode path (`moss-rs --bytecode`) has the line but neither the column nor the file.

**Where a runtime error happened**

- Both engines now name the file, line and column of a runtime error: `main.moss:2:9: index 10 is outside a
  list of 3` on the Rust engine, `index 10 is outside a list of 3 at main.moss:2:9` on the JavaScript machine.
  Before this, the Rust engine's runtime errors carried no line at all, and neither engine named the file.
- The file is the module the failing statement came from, so an error raised inside `lib/text.moss` names that
  file even when the call came from `main.moss`: a function remembers the file it was defined in.
- The Rust lexer tracks columns and every statement carries one; the JavaScript parser does the same, and the
  compiler writes a column and a file index per instruction so the machine can point at the right file in a
  multi-module program.
- `test/positions.test.js` runs the same three failing programs on both engines and compares the position they
  report, including an error inside an imported module and one raised through two calls.
- Not in this merge, and written down in `rust/LIMITS.md`: a compile-time message from the checker, the compiler
  or the module loader still says `at line N` with no file and no column. The self-hosted checker in
  `selfhost/checker.moss` produces those same strings, so the two have to change together.

**Modules on the Rust engine**

- The Rust engine loads modules by the same rules as the reference now: a file's `module name;` decides what
  an `import "path";` without `as` binds to, `export let` parses and exports its value, two modules with one
  name are refused, a circular import names the file it came back to, and reaching for a name a module does
  not export is refused before the module runs, with the line it happened on.
- A module the Rust engine imports is checked by the Rust checker before it runs, so a type error inside a
  library is reported as a type error rather than surfacing later as a runtime failure.
- `test/rust-modules.test.js` runs seven multi-file projects on both engines and compares stdout and the
  error text; the Rust engine has six tests of its own for the same cases in `rust/src/vm.rs`.
- Still missing, and written down in `rust/LIMITS.md`: `pkg:` imports resolved through `moss_modules/`, and
  type checking across a module boundary.

**Licence**

- moss is MIT now, every file, in `LICENSE`, `package.json`, `rust/Cargo.toml`, the README and the
  playground footer. The GPL-3.0 and LGPL-3.0 files are gone. It is a deliberate exception to the
  GPL/LGPL/Fork-and-Use rule on his other repositories, which are unchanged.

**TLS serving on both engines**

- `serve_tls(port, handler, certificate, key)` serves https, on both engines: the Rust engine builds a rustls
  server from the certificate and key files, the JavaScript engine hands the same two files to node's https
  server. The certificate and key are read at startup, and a missing or unusable file stops the program with a
  clear error before it listens.
- No new crate: the server side uses the same rustls the client already had, and the PEM reader is a few lines
  over the engine's own base64 decoder.
- `test/serve.test.js` generates a throwaway certificate with openssl, serves the same program over TLS on both
  engines, and compares status, content type and body for a route and a missing page, checking that the
  connection really negotiated TLS.
- The Rust engine's server loop now works over any byte stream, so http and https share one request reader and
  one response writer rather than two copies.

**Compression catches up with zlib**

- The Rust engine's deflate writes dynamic Huffman blocks now: it counts the symbols it actually used, builds
  length-limited Huffman codes for literals and distances (fifteen bits, seven for the code-length alphabet),
  writes the code lengths run-length encoded, and falls back to a fixed block when that comes out smaller.
- The sizes are level with zlib on the texts the tests use: 245 bytes of repeated sentence pack to 123 on the
  Rust engine against node's 125, and twenty kilobytes of the same to 164 against 166. The README states it as
  parity on those texts, not as a claim to beat zlib everywhere.
- `test/zlib.test.js` now holds the Rust engine to that standard instead of a percentage: its output must be
  within five per cent of zlib's on the same text, and node must be able to open it.
- A block whose codes would need more than fifteen bits falls back to fixed Huffman rather than failing, so a
  pathological input loses compression instead of producing an invalid stream.

**Compression gets a search**

- The Rust engine's deflate now looks at up to twenty-four earlier positions with the same three-byte start
  instead of only the most recent one, and it looks one byte ahead before taking a match, so a longer match
  one byte later is not lost. On 245 bytes of repeated sentence that is 152 bytes against the 155 the single
  candidate managed, and on twenty kilobytes it is 260 against 166 from node.
- It is still fixed Huffman, so the ceiling is the literal coding rather than the search: the remaining gap
  to zlib is the dynamic Huffman table zlib fits to the data. The README says exactly that instead of
  implying parity.

**One wording for a file that cannot be read**

- The compiler in moss now names a file it cannot read the way the reference does: the resolved absolute path
  and the line, instead of the path as written and no line. A program that hits a bad `use` sees the same
  sentence on both compilers.
- The parity tests pass the same absolute paths to both compilers, which is what the comparison always meant:
  the reference was being handed a resolved path and the self-hosted one a relative one.

**The calls with a time limit of their own on the Rust engine**

- `http_get_bytes_for(url, headers, timeout_ms)` and `http_post_bytes_for(url, headers, bytes, timeout_ms)`
  run on the Rust engine now, so the two calls that exist for an upload or a slow link are no longer
  JavaScript only. A budget under 1000 ms comes back as an error result with the same words the JavaScript
  engine uses, line number included, instead of stopping the program.
- `test/http.test.js` covers both: a budgeted GET and a budgeted POST against the local server compared byte
  for byte across the engines, and the too-small budget checked as an error value.

**env and the Telegram client on the Rust engine**

- `env(name)` runs on the Rust engine now, reading the process environment and giving nil for a name that is
  not set, which is what the JavaScript host gives. Without it the Telegram library could not even find its
  API base on the Rust side.
- The Telegram client runs on the Rust engine: `get_updates` and `send_message` over https against the real
  api, with the same error text as the JavaScript engine ("telegram said: Not Found" for a bad token).
  `test/https.test.js` now proves it on both engines with a deliberately invalid token, so it never touches a
  live bot.
- Found while doing it: rustls reports Telegram's connection close as an unexpected end of stream, because
  the api hangs up without a TLS close_notify. The reader now treats that as the end of the answer instead of
  failing a request that had already arrived.
- `test/env.test.js` is the parity test for `env()`: a variable that is set comes back as its text, one that
  is not comes back as nil, and both engines print the same thing.
- `test/https.test.js` also runs the real `lib/telegram.moss` on both engines, so the library itself is
  proved, not only the calls it makes. The fixture that talks to the api is self-contained instead of using
  the library: the self-hosted compiler tests compile every source in the repo, and a fixture that reaches
  out of its own directory for `use "lib/telegram.moss"` broke them, which is how this commit's first CI run
  went red.

**https on the Rust engine**

- `https://` works on the Rust engine now, through `rustls` with the `ring` provider and `webpki-roots` for
  the trust store. It is the only third-party code in the engine, and it is gated to non-wasm targets so the
  browser build stays dependency free.
- What it costs, measured rather than guessed: the release binary goes from 1,041,032 to 2,445,656 bytes,
  a cold build from nine seconds to twenty-eight, and `Cargo.lock` holds 28 packages. The README says so in
  the same breath as the feature.
- The https path is in `rust/src/http.rs` next to the plain one, and it parses the answer from a byte buffer
  rather than a stream, so a chunked or length-delimited body is read the same way on both.
- `test/https.test.js` runs one program on both engines against the live web: `https://example.com/` answers
  200 with the same body length and the same marker on both, and `https://expired.badssl.com/` is refused by
  both, which is the certificate check proving itself. The test skips itself when the machine has no network.
- Unit tests in `http.rs` cover a secure URL's port and path and the byte-buffer answer reader.

**The server on the Rust engine**

- `serve(port, handler)` runs on the Rust engine now: `moss-rs --serve program.json` runs the program, takes
  the handler it registered, and serves it from two worker threads by default (`--workers N` for more), each
  with its own machine and heap, which is the pool shape the JavaScript engine has.
- The request value is the same map the JavaScript engine builds - `method`, `path`, `query`, `headers`,
  `body` - and the response is read the same way: `status`, `body`, `type`, `location`. A handler that fails
  answers 500 with `moss: <error>` in the body and `text/plain; charset=utf-8`, word for word what the
  JavaScript server answers.
- The request reader and the response writer are in `rust/src/serve.rs`, over the same `std::net` sockets the
  http client uses, with tests for query decoding and status lines.
- `test/serve.test.js` starts one server program on both engines and compares six routes: a query, a POST
  body, a request header, a redirect, a missing page and a handler that fails. Every answer matches, including
  the 500 body and the line number in it.
- Found while doing it, and fixed: a served program on the JavaScript engine could not read a file, because
  the worker's host had only `onServe` and none of the file builtins. `src/server-worker.js` now builds the
  same host the command line does, so a server that reads its configuration from a file works on both engines.
- The server reads a chunked request body as well as one with a length, which is what a browser sends when
  it uploads without knowing the size. `test/serve.test.js` sends one and compares the answer across the
  engines.
- Not there yet: one port per program. The README says so.

**The web on the Rust engine**

- `http_get`, `http_post`, `http_get_bytes` and `http_post_bytes` run on the Rust engine now, from
  `rust/src/http.rs`, over `std::net` sockets with no crates: it writes the request, reads the status line
  and headers, and reads a `content-length` body, a chunked body or a body that ends with the connection.
- The result is the same shape the JavaScript engine gives, `ok({status, body, headers})` with the headers
  in lowercase, and the errors carry the same text: a refused connection is
  `connect ECONNREFUSED 127.0.0.1:9 | code=ECONNREFUSED errno=-111 syscall=connect`, an unknown host is
  `getaddrinfo ENOTFOUND host | code=ENOTFOUND errno=-3008 syscall=getaddrinfo`, and a slow server ends as
  `HTTP request exceeded 65000 ms | code=ETIMEDOUT`.
- `test/http.test.js` starts a local server, runs one moss program against it on both engines and compares
  the output line by line, including a 404, a chunked body, a POST with its content type and a connection
  that is refused, so the two clients are proved interchangeable on what a program can observe.
- Not there yet, and said so in the README: TLS. `https://` is refused on the Rust engine with a clear
  error, because a TLS client without crates means writing a cipher suite by hand. The `_for` calls that
  take a time limit of their own are still JavaScript only.

**Compression on the Rust engine**

- `inflate`, `deflate` and `deflate_raw` run on the Rust engine now, from `rust/src/zlib.rs`, written by
  hand because the engine takes no crates. `inflate` takes the zlib wrapper or a raw stream and reads
  stored, fixed Huffman and dynamic Huffman blocks; the tests cover all three, a truncated stream and
  rubbish.
- `deflate` writes a zlib wrapper with the Adler-32 check, `deflate_raw` a bare stream, both as one fixed
  Huffman block over a greedy match. Valid and readable by any inflater, and smaller than the input on
  ordinary text, but it packs less than node's zlib: 155 bytes against 108 for the test sentence. The
  README says so rather than implying parity.
- `test/zlib.test.js` runs the same moss program on both engines and compares the output line by line, and
  opens each engine's compressed bytes with node's zlib and its raw inflater, so a stream written by
  either engine is proved readable by the other.

**The Rust engine gets a host**

- Bytes are a value on the Rust engine now: `bytes_from_codes`, `bytes_codes`, `bytes_len`, `bytes_slice`,
  `bytes_join`, `bytes_from_text`, `bytes_text`, `base64_encode` and `base64_decode`, with the same result
  values and the same errors the JavaScript machine gives. The base64 reader and writer are in
  `rust/src/bytes.rs`, with tests for the padding cases and for what is not base64.
- The file host: `read_bytes`, `write_bytes`, `append_bytes`, `list_dir`, `make_dir`, `remove_file`,
  `rename_file` and `file_size`, joining the text file calls the engine already had. Error values carry
  Node's wording, so a program sees the same message on both engines.
- `run(words, timeout_ms)` starts another program and gives back `status`, `timed_out`, and `stdout` and
  `stderr` as bytes. The pipes are read on their own threads, so a child that talks a lot cannot stall the
  wait, and a child that overruns is killed and comes back as `-1` with `timed_out` true.
- The engine prints the lines a program printed before it failed, the way the JavaScript machine does,
  instead of swallowing them with the error.
- The checker in `selfhost/checker.moss` knows the new builtins, so the compiler written in moss still
  compiles every source in the repo exactly as the reference does.
- `test/bytecode-host.test.js` runs one program that uses all of it on both engines in a fresh directory
  and compares the output byte for byte, checks the files and directories it made are really on disk, and
  checks a missing program comes back as an error value in the same shape.
- Still the JavaScript machine's alone: `http`, `inflate`, `deflate`, `deflate_raw` and `serve`.

**moss compiles moss on the Rust engine**

- `selfhost/` is the compiler written in moss: lexer, parser, checker, module linker and code generator,
  and `selfhost/compile.moss` runs the whole thing on a file given in `args()` and prints the bytecode as
  JSON. It reads source with `read_file`, which now hands back `result<string>`, and its builtin type table
  matches the JavaScript checker's.
- The Rust bytecode engine has a host for that: `args()`, `read_file`, `write_file` and `append_file`,
  with the same result values the JavaScript host gives, so `moss-rs --bytecode program.json -- file.moss`
  runs a compiler that was written in moss.
- `test/selfhost-rust.test.js` runs the fixed point through the `moss-rs` binary: the JavaScript compiler
  builds stage 0, the Rust engine runs stage 0 on `selfhost/compile.moss` to get stage 1, runs stage 1 to
  get stage 2, and stage 2 has to be byte-identical to stage 1 and stage 1 has to equal what the JavaScript
  compiler produces. It also runs programs compiled that way on the Rust engine and compares their output.
- The collector grows its threshold with the live set instead of collecting every 4000 allocations, which
  is what made self-compilation take minutes instead of a second.

**One compiler, two machines**

- `moss bytecode file.moss` writes the compiled program as JSON: the instructions, the line each one came
  from, and the constant table, with every function in it as its own name, arity, parameters, code and
  lines. It is the same bytecode the JavaScript machine runs, written down instead of run.
- `moss-rs --bytecode program.json` runs that JSON on the Rust engine. The engine reads the JSON with a
  reader of its own, keeps the stack machine, environments, closures, scopes and result unwrapping the
  JavaScript machine has, and gives back the same output. `moss-rs` still runs a `.moss` file directly
  when it is handed one.
- The two engines are compared on the benchmark and example corpus: every program is compiled once,
  the same JSON goes to both machines, and the output has to match line for line.
- Rust unit tests cover the JSON reader, the bytecode reader and the machine, and the `rust` CI job runs
  them before it compares the engines.


**Programs**

- `run(args, timeout_ms)` starts another program and gives `result<map<any>>` with `status`, `timed_out`,
  and `stdout` and `stderr` as bytes. A non-zero exit is data, not an error, and so is a program that
  runs past its time limit: `status` is `-1` and `timed_out` is `true`. A program that is not there is an
  error value. The work is the host's `spawnSync`, so the Rust engine has no `run` yet.

**Tests run with the same host as a program**

- `moss test` gives every test case the file and compression hooks a normal run has, so a case can
  write a file, read it back, deflate it and check it, instead of failing on a missing host.
- The hooks live in one place, `src/host.js`, used by the command line and by the test runner.

**Compression**

- `inflate(bytes)` reads a zlib stream or a raw deflate stream, stored, fixed Huffman or dynamic
  Huffman blocks, and gives back `result<bytes>`, so the text inside a PDF stream or a DOCX entry can
  be read at last.
- `deflate(bytes)` writes a zlib wrapper and `deflate_raw(bytes)` writes a raw deflate stream, so a
  DOCX or a PDF can be written as well as read.
- The work is the host's zlib on the JavaScript engine, not a decoder written in moss, and the README
  says so. The Rust engine has no compression yet.

**Files**

- `read_file`, `write_file` and `append_file` for text, and `read_bytes`, `write_bytes` and
  `append_bytes` for octets, so a program can keep state, logs and caches between runs.
- All six return results: a missing file or a refused write is a value handled with `is_err` and
  `error_of`, not a crash. `read_file` used to return a bare string and throw; it returns
  `result<string>` now.
- Text and bytes stay separate, because a binary file read as text is a corrupted file.

**Bytes**

- A `bytes` value carries arbitrary octets, one to one, which a string cannot: `bytes_from_codes`,
  `bytes_codes`, `bytes_len`, `bytes_slice`, `bytes_join`, `bytes_from_text`, `bytes_text`,
  `base64_encode` and `base64_decode`. `len` and `slice` accept bytes too, `==` compares them by
  octet, and `json_stringify` refuses them rather than pretending.
- `http_get_bytes` and `http_post_bytes` move bytes over HTTP in both directions without decoding them
  as text, so a binary download or upload survives intact.
- `examples/zip_bytes.moss` builds a real ZIP in moss with correct CRC32 values, and the tests open
  the result with Python's `zipfile`.
- The Rust engine does not have bytes yet; a program that uses them runs on the JavaScript engine.

## 1.1.0

First tagged release.

**The language**

- Modules: `module`, `export`, `import ... as`, `use`. Private names stay private, one copy of a module
  is shared by every import, and a circular import is refused with the cycle named.
- Packages: a manifest written in moss (`moss.manifest.moss`), `moss get` pulling dependencies from
  GitHub into `moss_modules/` with a lockfile and a sha256 per package, and `pkg:` paths.
- Types: a static checker with inference, `any` as the escape hatch, function, list, map and result
  types, and errors that name their line.
- Errors as values: `ok`, `err`, `result<T>`, `?` propagation, `unwrap`, `unwrap_or`, `error_of`,
  `is_ok`, `is_err`, `parse_number`.
- Memory: a mark and sweep collector that frees cycles, `gc()` and `heap_stats()`.
- Concurrency: `serve()` behind a worker pool, `--workers N`, `sleep(ms)`.
- Talking to the web: `http_get`, `http_post`, `parse_json`, `env`, with a working Telegram client and
  bot built on them.

**Two engines**

- A bytecode VM in JavaScript as the reference, and a Rust engine with the same lexer, parser, checker,
  resolver, VM and collector. The parity tests run the same programs through both and compare output.
- The Rust engine builds to WebAssembly for the playground.

**Tooling**

- `moss fmt` (with `--check` and `--stdout`), `moss check`, `moss lint` (with `--strict`), `moss test`,
  `moss trace` (with `--profile`), `moss get`, `moss init`, and a repl.
- A test runner in the language itself: `test("name", fn () { ... })` with `assert_equal` and
  `assert_true`.

**Documents**

- `SPEC.md`, the language specification.
- `GUIDE.md`, the tutorial.
- `DEPLOY.md`, how the bot runs on a host that stays up.

199 tests.

## 0.1.0

The first working interpreter: a lexer, a parser, a bytecode compiler, a VM, closures, lists, maps,
strings, numbers, loops, and the standard library.
