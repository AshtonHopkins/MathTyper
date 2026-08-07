// Prevents a console window appearing alongside the app on Windows release
// builds. Debug builds keep it, because that is where panics are read.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    mathtyper_lib::run()
}
