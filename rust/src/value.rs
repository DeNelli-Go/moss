use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

#[derive(Clone)]
pub enum Value {
    Nil,
    Bool(bool),
    Number(f64),
    Text(Rc<String>),
    Bytes(Rc<Vec<u8>>),
    List(Rc<RefCell<Vec<Value>>>),
    Map(Rc<RefCell<MapValue>>),
    Function(Rc<Callable>),
    Builtin(&'static str),
}

#[derive(Clone)]
pub enum Callable {
    Interpreted(Rc<crate::closure::Closure>),
    Compiled(Rc<crate::vm::Function>),
}

pub struct MapValue {
    pub entries: Vec<(String, Value)>,
    pub index: HashMap<String, usize>,
}

impl MapValue {
    pub fn new() -> MapValue {
        MapValue { entries: Vec::new(), index: HashMap::new() }
    }

    pub fn get(&self, key: &str) -> Option<Value> {
        self.index.get(key).map(|at| self.entries[*at].1.clone())
    }

    pub fn set(&mut self, key: String, value: Value) {
        match self.index.get(&key) {
            Some(at) => self.entries[*at].1 = value,
            None => {
                self.index.insert(key.clone(), self.entries.len());
                self.entries.push((key, value));
            }
        }
    }

    pub fn has(&self, key: &str) -> bool {
        self.index.contains_key(key)
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn keys(&self) -> Vec<String> {
        self.entries.iter().map(|(key, _)| key.clone()).collect()
    }
}
