use std::collections::HashMap;
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

fn table() -> &'static Mutex<HashMap<u64, TcpStream>> {
    static TABLE: OnceLock<Mutex<HashMap<u64, TcpStream>>> = OnceLock::new();
    TABLE.get_or_init(|| Mutex::new(HashMap::new()))
}

fn counter() -> &'static Mutex<u64> {
    static COUNTER: OnceLock<Mutex<u64>> = OnceLock::new();
    COUNTER.get_or_init(|| Mutex::new(0))
}

pub struct Received {
    pub data: Vec<u8>,
    pub closed: bool,
    pub timed_out: bool,
}

pub fn connect(host: &str, port: u16, timeout_ms: u64) -> Result<u64, String> {
    let address = format!("{host}:{port}");
    let addresses = match address.to_socket_addrs() {
        Ok(addresses) => addresses,
        Err(error) => return Err(format!("could not reach {address}: {error}")),
    };
    let mut problem = format!("could not reach {address} within {timeout_ms} ms");
    let mut opened = None;
    for candidate in addresses {
        match TcpStream::connect_timeout(&candidate, Duration::from_millis(timeout_ms)) {
            Ok(stream) => {
                opened = Some(stream);
                break;
            }
            Err(error) => problem = format!("could not reach {address}: {error}"),
        }
    }
    let stream = match opened {
        Some(stream) => stream,
        None => return Err(problem),
    };
    let _ = stream.set_nodelay(true);
    let mut next = match counter().lock() {
        Ok(next) => next,
        Err(poisoned) => poisoned.into_inner(),
    };
    *next += 1;
    let handle = *next;
    let mut open = match table().lock() {
        Ok(open) => open,
        Err(poisoned) => poisoned.into_inner(),
    };
    open.insert(handle, stream);
    Ok(handle)
}

pub fn send(handle: u64, data: &[u8]) -> Result<usize, String> {
    let mut open = match table().lock() {
        Ok(open) => open,
        Err(poisoned) => poisoned.into_inner(),
    };
    let stream = open.get_mut(&handle).ok_or_else(|| format!("there is no open connection {handle}"))?;
    stream.write_all(data).map_err(|error| format!("could not send on connection {handle}: {error}"))?;
    Ok(data.len())
}

pub fn recv(handle: u64, timeout_ms: u64) -> Result<Received, String> {
    let mut open = match table().lock() {
        Ok(open) => open,
        Err(poisoned) => poisoned.into_inner(),
    };
    let stream = open.get_mut(&handle).ok_or_else(|| format!("there is no open connection {handle}"))?;
    stream
        .set_read_timeout(Some(Duration::from_millis(timeout_ms)))
        .map_err(|error| format!("could not set a read timeout on connection {handle}: {error}"))?;
    let mut buffer = vec![0u8; 65536];
    match stream.read(&mut buffer) {
        Ok(0) => Ok(Received { data: Vec::new(), closed: true, timed_out: false }),
        Ok(got) => {
            buffer.truncate(got);
            Ok(Received { data: buffer, closed: false, timed_out: false })
        }
        Err(error) if error.kind() == ErrorKind::WouldBlock || error.kind() == ErrorKind::TimedOut => {
            Ok(Received { data: Vec::new(), closed: false, timed_out: true })
        }
        Err(error) => Err(format!("could not read from connection {handle}: {error}")),
    }
}

pub fn close(handle: u64) {
    let mut open = match table().lock() {
        Ok(open) => open,
        Err(poisoned) => poisoned.into_inner(),
    };
    if let Some(stream) = open.remove(&handle) {
        let _ = stream.shutdown(std::net::Shutdown::Both);
    }
}
