//! A refused stop fails its own test and nothing else (test-turns spec 3). The planted cases run as
//! their own process, since a second panic while one unwinds ends the whole test program.

use std::process::{Command, Output};

use crate::support::Scratch;

const REFUSAL: &str = "pid 4294967295 is not a scratch deck";

#[test]
#[ignore = "planted: run by the tests below, in a process of its own"]
fn planted_failure() {
    let _deck = Scratch::refusing();
    panic!("the planted failure");
}

#[test]
#[ignore = "planted: run by the tests below, in a process of its own"]
fn planted_two_decks() {
    let _decks = (Scratch::refusing(), Scratch::refusing());
}

#[test]
#[ignore = "planted: run by the tests below, in a process of its own"]
fn planted_neighbour() {}

/// This test program again, on one planted case and its neighbour alone.
fn run_planted(case: &str) -> (Output, String) {
    let out = Command::new(std::env::current_exe().expect("this test program"))
        .args([case, "shutdown::planted_neighbour", "--exact", "--ignored"])
        .output()
        .expect("the test program runs again");
    let text = String::from_utf8_lossy(&[out.stdout.as_slice(), &out.stderr].concat()).into_owned();
    (out, text)
}

#[test]
fn a_refused_stop_fails_one_test() {
    let (out, text) = run_planted("shutdown::planted_failure");
    assert_eq!(out.status.code(), Some(101), "{text}");
    assert!(text.contains("1 passed; 1 failed"), "{text}");
    assert!(text.contains("the planted failure"), "{text}");
    assert!(text.contains(REFUSAL), "{text}");
}

#[test]
fn two_refused_stops_fail_one_test() {
    let (out, text) = run_planted("shutdown::planted_two_decks");
    assert_eq!(out.status.code(), Some(101), "{text}");
    assert!(text.contains("1 passed; 1 failed"), "{text}");
    assert_eq!(text.matches(REFUSAL).count(), 2, "{text}");
}
