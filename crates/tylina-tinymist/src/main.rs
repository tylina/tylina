use std::{
    error::Error,
    io::{self, BufRead, Read, Write},
};
use tylina_tinymist::CompilerRuntime;

fn main() {
    if let Err(err) = run_main() {
        eprintln!("{err}");
        std::process::exit(1);
    }
}

fn run_main() -> Result<(), Box<dyn Error>> {
    if std::env::args().any(|arg| arg == "--serve") {
        return run_server();
    }

    let mut input = String::new();
    io::stdin().read_to_string(&mut input)?;
    let mut runtime = CompilerRuntime::default();
    let response = runtime.request(&input)?;

    serde_json::to_writer(io::stdout(), &response)?;
    Ok(())
}

fn run_server() -> Result<(), Box<dyn Error>> {
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    let mut runtime = CompilerRuntime::default();

    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }

        let response = runtime.serve(&line);
        serde_json::to_writer(&mut stdout, &response)?;
        writeln!(stdout)?;
        stdout.flush()?;
    }

    Ok(())
}
