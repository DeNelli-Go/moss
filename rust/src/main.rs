mod ast;
mod builtins;
mod closure;
mod value;
mod bytecode;
mod bytes;
mod http;
mod serve;
mod sockets;
#[cfg(not(target_arch = "wasm32"))]
mod tls;
mod zlib;
mod engine;
mod json;
mod checker;
mod lexer;
mod parser;
mod resolver;
mod types;
#[cfg(target_arch = "wasm32")]
mod wasm;
mod vm;
#[cfg(target_arch = "wasm32")]
pub use wasm::*;

use std::env;
use std::fs;
use std::process::ExitCode;

thread_local! {
    static ENGINE_MACHINE: std::cell::RefCell<Option<engine::Machine>> = const { std::cell::RefCell::new(None) };
}

fn engine_builtin(name: &str, args: &[crate::value::Value], line: u32, output: &mut Vec<String>) -> Result<crate::value::Value, String> {
    ENGINE_MACHINE.with(|slot| {
        let mut holder = slot.borrow_mut();
        if holder.is_none() {
            *holder = Some(engine::Machine {
                output: Vec::new(),
                steps: 0,
                max_steps: 0,
                argv: Vec::new(),
                serve_calls: Vec::new(),
                serving: false,
            });
        }
        let machine = match holder.as_mut() {
            Some(machine) => machine,
            None => return Err(format!("there is no machine for {name}()")),
        };
        let value = machine.call_builtin(name, args, line)?;
        output.append(&mut machine.output);
        Ok(value)
    })
}

fn install_builtin_hook() {
    vm::BUILTIN_HOOK.set(engine_builtin).ok();
}

fn main() -> ExitCode {
    install_builtin_hook();
    let args: Vec<String> = env::args().collect();
    let Some(path) = args.iter().skip(1).find(|argument| !argument.starts_with('-')) else {
        eprintln!("moss-rs: give me a file to run");
        return ExitCode::FAILURE;
    };
    let bytecode_mode = args.iter().any(|argument| argument == "--bytecode") || path.ends_with(".json");
    if bytecode_mode {
        let text = match fs::read_to_string(path) {
            Ok(text) => text,
            Err(error) => {
                eprintln!("moss-rs: cannot read {path}: {error}");
                return ExitCode::FAILURE;
            }
        };
        let program = match bytecode::decode(&text) {
            Ok(program) => program,
            Err(error) => {
                eprintln!("moss-rs: {error}");
                return ExitCode::FAILURE;
            }
        };
        let rest = match args.iter().position(|argument| argument == "--") {
            Some(at) => args[at + 1..].to_vec(),
            None => Vec::new(),
        };
        if args.iter().any(|argument| argument == "--serve") {
            let workers = args
                .iter()
                .position(|argument| argument == "--workers")
                .and_then(|at| args.get(at + 1))
                .and_then(|value| value.parse::<usize>().ok())
                .unwrap_or(0);
            return match engine::serve_main(&text, rest, workers) {
                Ok(()) => ExitCode::SUCCESS,
                Err(error) => {
                    eprintln!("moss-rs: {error}");
                    ExitCode::FAILURE
                }
            };
        }
        let (output, failure) = engine::run_with_argv(program, 500_000_000, rest);
        for line in output {
            println!("{line}");
        }
        return match failure {
            Some(error) => {
                eprintln!("moss-rs: {error}");
                ExitCode::FAILURE
            }
            None => ExitCode::SUCCESS,
        };
    }
    let source = match fs::read_to_string(path) {
        Ok(source) => source,
        Err(error) => {
            eprintln!("moss-rs: cannot read {path}: {error}");
            return ExitCode::FAILURE;
        }
    };
    let tokens = match lexer::tokenize(&source) {
        Ok(tokens) => tokens,
        Err(error) => {
            eprintln!("moss-rs: {error}");
            return ExitCode::FAILURE;
        }
    };
    let mut parser = parser::Parser::new(tokens, path);
    let program = match parser.program() {
        Ok(program) => program,
        Err(error) => {
            eprintln!("moss-rs: {error}");
            return ExitCode::FAILURE;
        }
    };
    let base = std::path::Path::new(path)
        .parent()
        .map(|parent| parent.to_path_buf())
        .unwrap_or_else(|| std::path::PathBuf::from("."));
    let mut machine = vm::Machine::new(base);
    machine.set_entry(path);
    match machine.run(&program, parser.ids_used()) {
        Ok(()) => {
            for line in machine.output {
                println!("{line}");
            }
            ExitCode::SUCCESS
        }
        Err(error) => {
            eprintln!("moss-rs: {error}");
            ExitCode::FAILURE
        }
    }
}
