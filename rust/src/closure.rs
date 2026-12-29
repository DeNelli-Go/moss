use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use crate::bytecode::Function;
use crate::value::Value;

pub type EnvRef = Rc<RefCell<Env>>;

pub struct Env {
    pub vars: HashMap<String, Value>,
    pub parent: Option<EnvRef>,
}

impl Env {
    pub fn new(parent: Option<EnvRef>) -> EnvRef {
        Rc::new(RefCell::new(Env { vars: HashMap::new(), parent }))
    }

    pub fn define(env: &EnvRef, name: &str, value: Value) {
        env.borrow_mut().vars.insert(name.to_string(), value);
    }

    pub fn find(env: &EnvRef, name: &str) -> Option<EnvRef> {
        let mut current = Some(env.clone());
        while let Some(scope) = current {
            if scope.borrow().vars.contains_key(name) {
                return Some(scope);
            }
            current = scope.borrow().parent.clone();
        }
        None
    }

    pub fn get(env: &EnvRef, name: &str, line: u32) -> Result<Value, String> {
        match Env::find(env, name) {
            Some(scope) => Ok(scope.borrow().vars.get(name).cloned().unwrap_or(Value::Nil)),
            None => Err(format!("undefined name {name} at line {line}")),
        }
    }

    pub fn set(env: &EnvRef, name: &str, value: Value, line: u32) -> Result<(), String> {
        match Env::find(env, name) {
            Some(scope) => {
                scope.borrow_mut().vars.insert(name.to_string(), value);
                Ok(())
            }
            None => Err(format!("cannot assign to undefined name {name} at line {line}")),
        }
    }
}

pub struct Closure {
    pub proto: Rc<Function>,
    pub env: EnvRef,
}

