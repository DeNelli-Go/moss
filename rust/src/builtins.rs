pub const BUILTINS: [&str; 91] = [
    "len", "str", "num", "http_get", "http_post", "bytes_from_codes", "bytes_codes", "bytes_len",
    "sha256", "sha1",
    "bytes_slice", "bytes_join", "bytes_from_text", "bytes_text", "base64_encode", "base64_decode",
    "http_get_bytes", "http_post_bytes", "http_get_bytes_for", "http_post_bytes_for", "env", "parse_json", "read_file", "write_file", "append_file",
    "inflate", "deflate", "deflate_raw", "read_bytes", "write_bytes", "append_bytes", "args", "run",
    "sleep", "parse_number", "type", "push", "pop", "keys", "has", "split", "join", "upper", "lower",
    "print", "json_parse", "json_stringify", "abs", "floor", "ceil", "round", "sqrt", "min", "max",
    "trim", "contains", "replace", "slice", "sort", "reverse", "sum", "text", "html", "json",
    "redirect", "status", "query", "clock", "test", "assert_equal", "assert_true", "ok", "err",
    "is_ok", "is_err", "unwrap", "unwrap_or", "error_of", "serve", "serve_tls", "gc", "heap_stats",
    "list_dir", "make_dir", "remove_file", "rename_file", "file_size",
    "tcp_connect", "tcp_send", "tcp_recv", "tcp_close",
];
