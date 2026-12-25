//! The private named pipe between CapKit and its `--mcp` helper.
//!
//! Pipe names are visible to every user of the computer, so the name carries the user's SID, the
//! access list lets in that user only, and the helper checks who owns the other end.

use std::{ffi::c_void, io, time::Duration};

use tokio::net::windows::named_pipe::{
    ClientOptions, NamedPipeClient, NamedPipeServer, ServerOptions,
};
use windows::{
    Win32::{
        Foundation::{CloseHandle, HANDLE, HLOCAL, LocalFree},
        Security::{
            Authorization::{
                ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW,
                SDDL_REVISION_1,
            },
            GetTokenInformation, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY,
            TOKEN_USER, TokenUser,
        },
        System::{
            Pipes::GetNamedPipeServerProcessId,
            Threading::{
                GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION,
            },
        },
    },
    core::{HSTRING, PWSTR},
};

/// Windows reports this while every waiting instance is taken.
const PIPE_BUSY: i32 = 231;

struct OwnedHandle(HANDLE);

impl Drop for OwnedHandle {
    fn drop(&mut self) {
        // SAFETY: the handle was opened by this module and is closed once.
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

/// The SID of the user a process runs as, as text (`S-1-5-…`).
fn process_user(process: HANDLE) -> windows::core::Result<String> {
    // SAFETY: every buffer outlives the call that fills it, its size is passed along, and memory
    // Windows allocates is released with `LocalFree` after the text is copied out.
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(process, TOKEN_QUERY, &mut token)?;
        let token = OwnedHandle(token);
        let mut length = 0;
        let _ = GetTokenInformation(token.0, TokenUser, None, 0, &mut length);
        // `u64` keeps the buffer aligned for the pointer inside `TOKEN_USER`.
        let mut buffer = vec![0_u64; (length as usize).div_ceil(8).max(1)];
        GetTokenInformation(
            token.0,
            TokenUser,
            Some(buffer.as_mut_ptr().cast::<c_void>()),
            length,
            &mut length,
        )?;
        let user = &*buffer.as_ptr().cast::<TOKEN_USER>();
        let mut text = PWSTR::null();
        ConvertSidToStringSidW(user.User.Sid, &mut text)?;
        let sid = text.to_string();
        LocalFree(Some(HLOCAL(text.0.cast())));
        Ok(sid?)
    }
}

fn current_user() -> io::Result<String> {
    // SAFETY: the pseudo handle for this process is always valid and needs no closing.
    process_user(unsafe { GetCurrentProcess() }).map_err(io::Error::other)
}

/// The pipe of the signed-in user. Development builds use their own, like single instance does.
pub(crate) fn pipe_name() -> io::Result<String> {
    let suffix = if cfg!(debug_assertions) { "-dev" } else { "" };
    Ok(format!(r"\\.\pipe\capkit-ai-{}{suffix}", current_user()?))
}

/// Opens one server end. `first` refuses to join a pipe that something else already owns.
pub(crate) fn listen(name: &str, first: bool) -> io::Result<NamedPipeServer> {
    let list = HSTRING::from(format!("D:P(A;;GA;;;{})", current_user()?));
    let mut descriptor = PSECURITY_DESCRIPTOR::default();
    // SAFETY: the access list text is a valid wide string, `attributes` and the descriptor live
    // until the pipe has been created, and the descriptor is released once afterwards.
    unsafe {
        ConvertStringSecurityDescriptorToSecurityDescriptorW(
            &list,
            SDDL_REVISION_1,
            &mut descriptor,
            None,
        )
        .map_err(io::Error::other)?;
        let mut attributes = SECURITY_ATTRIBUTES {
            nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: descriptor.0,
            bInheritHandle: false.into(),
        };
        let pipe = ServerOptions::new()
            .first_pipe_instance(first)
            .reject_remote_clients(true)
            .create_with_security_attributes_raw(name, (&raw mut attributes).cast::<c_void>());
        LocalFree(Some(HLOCAL(descriptor.0)));
        pipe
    }
}

/// Connects to CapKit. Fails when CapKit is closed, AI control is off, or the pipe belongs to a
/// different Windows user.
pub(crate) async fn connect(name: &str) -> io::Result<NamedPipeClient> {
    let mut attempts = 0;
    let client = loop {
        match ClientOptions::new().open(name) {
            Ok(client) => break client,
            Err(error) if error.raw_os_error() == Some(PIPE_BUSY) && attempts < 20 => {
                attempts += 1;
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            Err(error) => return Err(error),
        }
    };
    if server_user(&client)? != current_user()? {
        return Err(io::Error::new(
            io::ErrorKind::PermissionDenied,
            "The pipe belongs to another user",
        ));
    }
    Ok(client)
}

fn server_user(client: &NamedPipeClient) -> io::Result<String> {
    use std::os::windows::io::AsRawHandle;
    let mut id = 0;
    // SAFETY: the pipe handle is open for the whole call, and the process handle is closed by
    // `OwnedHandle`.
    unsafe {
        GetNamedPipeServerProcessId(HANDLE(client.as_raw_handle()), &mut id)
            .map_err(io::Error::other)?;
        let process = OwnedHandle(
            OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, id).map_err(io::Error::other)?,
        );
        process_user(process.0).map_err(io::Error::other)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    #[test]
    fn the_pipe_name_belongs_to_the_user() {
        let name = pipe_name().unwrap();
        assert!(name.starts_with(r"\\.\pipe\capkit-ai-S-1-5-"), "{name}");
        assert!(name.ends_with("-dev"));
    }

    #[tokio::test]
    async fn the_same_user_can_talk_through_the_pipe() {
        let name = format!(r"\\.\pipe\capkit-ai-test-{}", uuid::Uuid::new_v4());
        assert!(connect(&name).await.is_err());
        let mut server = listen(&name, true).unwrap();
        // A second owner of the same name is refused.
        assert!(listen(&name, true).is_err());
        let mut client = connect(&name).await.unwrap();
        server.connect().await.unwrap();
        client.write_all(b"ping").await.unwrap();
        let mut bytes = [0; 4];
        server.read_exact(&mut bytes).await.unwrap();
        assert_eq!(&bytes, b"ping");
    }
}
