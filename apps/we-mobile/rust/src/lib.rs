//! `ad4m-phone-custody`, as the cdylib the Android app loads. Nothing is added here: the
//! `extern crate` keeps the crate's uniffi scaffolding (its `#[no_mangle]` exports) in the library.
extern crate ad4m_phone_custody as _;
