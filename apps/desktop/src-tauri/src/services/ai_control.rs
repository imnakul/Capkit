//! AI control: lets AI apps on this computer use CapKit through a private pipe.
//!
//! Invariants (see `docs/specs/ai-control.md`): the pipe exists only while the switch is on;
//! every request has an id made here, belongs to one connection, and ends exactly once, by
//! an answer, a cancel or a timeout; whatever arrives for an id that has ended is dropped.
//! The tools themselves run in the dashboard page, which is opened out of sight when needed.

use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex, MutexGuard},
    time::Duration,
};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, BufReader},
    sync::{Semaphore, mpsc, oneshot, watch},
    task::{JoinHandle, JoinSet},
    time::{sleep, timeout},
};
use uuid::Uuid;

use crate::error::SnaphubError;

pub const PROTOCOL: u32 = 1;
pub const STATUS_EVENT: &str = "capkit://ai-status";
pub const REQUEST_EVENT: &str = "capkit://ai-request";
pub const CANCEL_EVENT: &str = "capkit://ai-cancel";

const MAX_LINE_IN: u64 = 2 * 1024 * 1024;
const MAX_CONTENT_OUT: usize = 16 * 1024 * 1024;
const MAX_CONNECTIONS: usize = 4;
const MAX_WAITING_CALLS: usize = 8;
const MAX_NAME_CHARS: usize = 60;
const HELLO_DEADLINE: Duration = Duration::from_secs(5);
/// How long a request may go without an answer or progress. Exports report progress.
const QUIET_LIMIT: Duration = Duration::from_secs(180);
/// How long the page may take to open and load.
const PAGE_DEADLINE: Duration = Duration::from_secs(20);
/// How long a page nobody has seen is kept after the last request.
const PAGE_IDLE: Duration = Duration::from_secs(120);

// ---------------------------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AiClient {
    pub name: String,
    pub version: String,
}

/// What the helper sends, one JSON object per line.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum FromHelper {
    Hello {
        protocol: u32,
        client: AiClient,
    },
    Call {
        id: u64,
        tool: String,
        arguments: Map<String, Value>,
    },
    Cancel {
        id: u64,
    },
}

/// What CapKit sends back, one JSON object per line.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum FromApp {
    Progress {
        id: u64,
        fraction: f64,
        message: String,
    },
    Result {
        id: u64,
        is_error: bool,
        content: Vec<AiContent>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum AiContent {
    Text { text: String },
    Image { mime_type: String, data: String },
}

impl AiContent {
    fn size(&self) -> usize {
        match self {
            Self::Text { text } => text.len(),
            Self::Image { mime_type, data } => mime_type.len() + data.len(),
        }
    }
}

/// One tool call, as the dashboard page receives it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRequestDto {
    pub id: String,
    pub client: String,
    pub tool: String,
    pub arguments: Map<String, Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AiState {
    Off,
    Listening,
    Error,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStatusDto {
    pub enabled: bool,
    pub state: AiState,
    pub error: Option<String>,
    /// Names of the connected AI apps, each once.
    pub clients: Vec<String>,
    /// The program an AI app starts, with `--mcp`.
    pub command: String,
}

#[derive(Serialize, Deserialize)]
struct AiConfig {
    version: u32,
    enabled: bool,
}

// ---------------------------------------------------------------------------------------------
// The service
// ---------------------------------------------------------------------------------------------

/// What the service needs from the app. Tests replace it.
pub trait AiHost: Send + Sync {
    fn status_changed(&self, status: &AiStatusDto);
    fn send_request(&self, request: &AiRequestDto);
    fn send_cancel(&self, id: &str);
    /// Makes sure the dashboard page exists, out of sight if it has to be opened. Blocks.
    fn open_page(&self) -> Result<(), SnaphubError>;
    /// Closes a page that was opened by `open_page` and never seen. Blocks.
    fn close_unseen_page(&self);
}

struct LiveRequest {
    connection: u64,
    call: u64,
    client: String,
    answer: oneshot::Sender<(bool, Vec<AiContent>)>,
    activity: watch::Sender<()>,
    outgoing: mpsc::UnboundedSender<FromApp>,
}

#[derive(Default)]
struct State {
    enabled: bool,
    listening: bool,
    error: Option<String>,
    next_connection: u64,
    clients: HashMap<u64, String>,
    live: HashMap<String, LiveRequest>,
    page_ready: bool,
    waiting_for_page: Vec<AiRequestDto>,
    /// Counts requests, so a timer can tell whether anything happened since it was set.
    activity: u64,
}

struct Listener {
    stop: watch::Sender<bool>,
    task: JoinHandle<()>,
}

struct Inner {
    host: Box<dyn AiHost>,
    config_path: PathBuf,
    command: String,
    pipe: Result<String, String>,
    state: Mutex<State>,
    /// Held while switching, so quick presses run one after the other.
    listener: tokio::sync::Mutex<Option<Listener>>,
}

#[derive(Clone)]
pub struct AiControl {
    inner: Arc<Inner>,
}

impl AiControl {
    pub fn new(host: Box<dyn AiHost>, config_path: PathBuf) -> Self {
        let command = std::env::current_exe()
            .map(|path| path.to_string_lossy().into_owned())
            .unwrap_or_default();
        let pipe = crate::platform::windows_pipe::pipe_name().map_err(|error| error.to_string());
        Self::with_parts(host, config_path, command, pipe)
    }

    fn with_parts(
        host: Box<dyn AiHost>,
        config_path: PathBuf,
        command: String,
        pipe: Result<String, String>,
    ) -> Self {
        let state = State {
            enabled: load_enabled(&config_path),
            ..State::default()
        };
        Self {
            inner: Arc::new(Inner {
                host,
                config_path,
                command,
                pipe,
                state: Mutex::new(state),
                listener: tokio::sync::Mutex::new(None),
            }),
        }
    }

    /// Starts listening if the user left AI control on. Needs the async runtime.
    pub async fn resume(&self) {
        let mut listener = self.inner.listener.lock().await;
        if self.inner.state().enabled && listener.is_none() {
            self.inner.start(&mut listener);
            self.inner.announce();
        }
    }

    pub fn status(&self) -> AiStatusDto {
        self.inner.status()
    }

    pub async fn set_enabled(&self, enabled: bool) -> Result<AiStatusDto, SnaphubError> {
        let mut listener = self.inner.listener.lock().await;
        save_enabled(&self.inner.config_path, enabled)?;
        if let Some(running) = listener.take() {
            let _ = running.stop.send(true);
            // The pipe is gone only once its task is, and a new one needs the name free.
            let _ = running.task.await;
        }
        {
            let mut state = self.inner.state();
            state.enabled = enabled;
            // A switched-off page drops its listener and reports again once it has a new one.
            state.page_ready &= enabled;
            state.listening = false;
            state.error = None;
        }
        if enabled {
            self.inner.start(&mut listener);
        }
        drop(listener);
        self.inner.announce();
        Ok(self.inner.status())
    }

    /// The page has its listener in place: hand over what arrived before that.
    pub fn page_ready(&self) {
        let waiting = {
            let mut state = self.inner.state();
            state.page_ready = true;
            std::mem::take(&mut state.waiting_for_page)
        };
        for request in &waiting {
            if self.is_live(&request.id) {
                self.inner.host.send_request(request);
            }
        }
    }

    /// The page was closed. Requests it was working on cannot finish.
    pub fn page_gone(&self) {
        let ended: Vec<LiveRequest> = {
            let mut state = self.inner.state();
            state.page_ready = false;
            state.waiting_for_page.clear();
            state.live.drain().map(|(_, request)| request).collect()
        };
        for request in ended {
            let _ = request.answer.send((
                true,
                vec![AiContent::Text {
                    text: "CapKit's window was closed before this finished. Try again.".into(),
                }],
            ));
        }
    }

    pub fn is_live(&self, id: &str) -> bool {
        self.inner.state().live.contains_key(id)
    }

    /// The AI app behind a request that is still running, for the approval dialog.
    pub fn client_of(&self, id: &str) -> Result<String, SnaphubError> {
        self.inner
            .state()
            .live
            .get(id)
            .map(|request| request.client.clone())
            .ok_or_else(|| SnaphubError::Ai("This request has ended".into()))
    }

    /// Passes the page's answer on. An id that has ended is ignored.
    pub fn respond(&self, id: &str, is_error: bool, content: Vec<AiContent>) {
        let Some(request) = self.inner.state().live.remove(id) else {
            return;
        };
        let size: usize = content.iter().map(AiContent::size).sum();
        let answer = if size > MAX_CONTENT_OUT {
            (
                true,
                vec![AiContent::Text {
                    text: "The answer was too large to send. Ask for less at once.".into(),
                }],
            )
        } else {
            (is_error, content)
        };
        let _ = request.answer.send(answer);
    }

    pub fn progress(&self, id: &str, fraction: f64, message: String) {
        let state = self.inner.state();
        let Some(request) = state.live.get(id) else {
            return;
        };
        let _ = request.activity.send(());
        let _ = request.outgoing.send(FromApp::Progress {
            id: request.call,
            fraction: if fraction.is_finite() {
                fraction.clamp(0.0, 1.0)
            } else {
                0.0
            },
            message,
        });
    }
}

impl Inner {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn status(&self) -> AiStatusDto {
        let state = self.state();
        let mut clients: Vec<String> = state.clients.values().cloned().collect();
        clients.sort();
        clients.dedup();
        AiStatusDto {
            enabled: state.enabled,
            state: match (state.enabled, state.listening) {
                (false, _) => AiState::Off,
                (true, true) => AiState::Listening,
                (true, false) => AiState::Error,
            },
            error: state.error.clone(),
            clients,
            command: self.command.clone(),
        }
    }

    fn announce(&self) {
        self.host.status_changed(&self.status());
    }

    fn start(self: &Arc<Self>, slot: &mut Option<Listener>) {
        let opened = self.pipe.clone().and_then(|name| {
            crate::platform::windows_pipe::listen(&name, true)
                .map(|server| (name, server))
                .map_err(|error| error.to_string())
        });
        match opened {
            Ok((name, server)) => {
                let (stop, stopped) = watch::channel(false);
                self.state().listening = true;
                let task = tokio::spawn(accept(Arc::clone(self), name, server, stopped));
                *slot = Some(Listener { stop, task });
            }
            Err(error) => self.state().error = Some(error),
        }
    }

    /// Runs one call to its end and returns what to tell the helper.
    async fn call(
        self: Arc<Self>,
        connection: u64,
        call: u64,
        tool: String,
        arguments: Map<String, Value>,
        outgoing: mpsc::UnboundedSender<FromApp>,
    ) {
        let id = Uuid::new_v4().to_string();
        let (answer, mut answered) = oneshot::channel();
        let (activity, mut active) = watch::channel(());
        let request = {
            let mut state = self.state();
            let Some(client) = state.clients.get(&connection).cloned() else {
                return;
            };
            state.activity += 1;
            state.live.insert(
                id.clone(),
                LiveRequest {
                    connection,
                    call,
                    client: client.clone(),
                    answer,
                    activity,
                    outgoing: outgoing.clone(),
                },
            );
            let request = AiRequestDto {
                id: id.clone(),
                client,
                tool,
                arguments,
            };
            if state.page_ready {
                Some(request)
            } else {
                state.waiting_for_page.push(request);
                None
            }
        };
        match request {
            Some(request) => self.host.send_request(&request),
            None => {
                let opener = Arc::clone(&self);
                let opened = tokio::task::spawn_blocking(move || opener.host.open_page()).await;
                if let Ok(Err(error)) = opened {
                    self.forget(&id);
                    let _ = outgoing.send(failure(call, &error.to_string()));
                    return;
                }
            }
        }

        let mut limit = PAGE_DEADLINE;
        let answer = loop {
            tokio::select! {
                answer = &mut answered => break answer.ok(),
                Ok(()) = active.changed() => limit = QUIET_LIMIT,
                () = sleep(limit) => {
                    let page_opened = !self
                        .state()
                        .waiting_for_page
                        .iter()
                        .any(|request| request.id == id);
                    if page_opened && limit == PAGE_DEADLINE {
                        limit = QUIET_LIMIT;
                        continue;
                    }
                    self.forget(&id);
                    self.host.send_cancel(&id);
                    break Some((true, vec![AiContent::Text {
                        text: "CapKit took too long to answer. Try again.".into(),
                    }]));
                }
            }
        };
        // Without an answer the call was cancelled, and nobody is waiting for one.
        if let Some((is_error, content)) = answer {
            let _ = outgoing.send(FromApp::Result {
                id: call,
                is_error,
                content,
            });
        }
        self.close_page_when_idle();
    }

    fn forget(&self, id: &str) {
        let mut state = self.state();
        state.live.remove(id);
        state.waiting_for_page.retain(|request| request.id != id);
    }

    /// Ends the running calls of a connection that match, and tells the page to stop.
    fn cancel(&self, matches: impl Fn(&LiveRequest) -> bool) {
        let ended: Vec<String> = {
            let mut state = self.state();
            let ended: Vec<String> = state
                .live
                .iter()
                .filter(|(_, request)| matches(request))
                .map(|(id, _)| id.clone())
                .collect();
            for id in &ended {
                state.live.remove(id);
            }
            state
                .waiting_for_page
                .retain(|request| !ended.contains(&request.id));
            ended
        };
        for id in &ended {
            self.host.send_cancel(id);
        }
    }

    fn close_page_when_idle(self: &Arc<Self>) {
        let seen = {
            let state = self.state();
            if !state.live.is_empty() {
                return;
            }
            state.activity
        };
        let inner = Arc::clone(self);
        tokio::spawn(async move {
            sleep(PAGE_IDLE).await;
            let idle = {
                let state = inner.state();
                state.live.is_empty() && state.activity == seen
            };
            if idle {
                let _ = tokio::task::spawn_blocking(move || inner.host.close_unseen_page()).await;
            }
        });
    }
}

fn failure(call: u64, text: &str) -> FromApp {
    FromApp::Result {
        id: call,
        is_error: true,
        content: vec![AiContent::Text { text: text.into() }],
    }
}

// ---------------------------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------------------------

async fn accept(
    inner: Arc<Inner>,
    name: String,
    mut server: tokio::net::windows::named_pipe::NamedPipeServer,
    mut stopped: watch::Receiver<bool>,
) {
    let seats = Arc::new(Semaphore::new(MAX_CONNECTIONS));
    let mut connections = JoinSet::new();
    loop {
        let connected = tokio::select! {
            connected = server.connect() => connected,
            _ = stopped.changed() => break,
            Some(_) = connections.join_next() => continue,
        };
        let next = match crate::platform::windows_pipe::listen(&name, false) {
            Ok(next) => next,
            Err(error) => {
                {
                    let mut state = inner.state();
                    state.listening = false;
                    state.error = Some(error.to_string());
                }
                break;
            }
        };
        let stream = std::mem::replace(&mut server, next);
        // Without a free seat the stream is dropped, which closes that connection.
        if connected.is_ok()
            && let Ok(seat) = Arc::clone(&seats).try_acquire_owned()
        {
            let inner = Arc::clone(&inner);
            connections.spawn(async move {
                let _seat = seat;
                serve(inner, stream).await;
            });
        }
    }
    drop(server);
    connections.shutdown().await;
    inner.announce();
}

/// Takes a connection off the list and ends its calls, however the connection ends.
struct Connected {
    inner: Arc<Inner>,
    id: u64,
}

impl Drop for Connected {
    fn drop(&mut self) {
        self.inner.state().clients.remove(&self.id);
        self.inner.cancel(|request| request.connection == self.id);
        self.inner.announce();
    }
}

async fn serve(inner: Arc<Inner>, stream: impl AsyncRead + AsyncWrite + Send + 'static) {
    let (reader, mut writer) = tokio::io::split(stream);
    let mut reader = BufReader::new(reader);
    let Ok(Some(FromHelper::Hello { protocol, client })) =
        timeout(HELLO_DEADLINE, read_message(&mut reader)).await
    else {
        return;
    };
    if protocol != PROTOCOL {
        return;
    }
    let id = {
        let mut state = inner.state();
        state.next_connection += 1;
        let id = state.next_connection;
        state.clients.insert(id, readable_name(&client.name));
        id
    };
    let connected = Connected {
        inner: Arc::clone(&inner),
        id,
    };
    inner.announce();

    let (outgoing, mut queued) = mpsc::unbounded_channel::<FromApp>();
    let write = async move {
        while let Some(message) = queued.recv().await {
            let Ok(mut line) = serde_json::to_vec(&message) else {
                continue;
            };
            line.push(b'\n');
            if writer.write_all(&line).await.is_err() || writer.flush().await.is_err() {
                break;
            }
        }
    };
    let read = async {
        let mut calls = JoinSet::new();
        while let Some(message) = read_message(&mut reader).await {
            while calls.try_join_next().is_some() {}
            match message {
                FromHelper::Hello { .. } => break,
                FromHelper::Call { id: call, .. } if calls.len() >= MAX_WAITING_CALLS => {
                    let _ = outgoing.send(failure(
                        call,
                        "CapKit is still working on earlier requests. Wait for one to finish.",
                    ));
                }
                FromHelper::Call {
                    id: call,
                    tool,
                    arguments,
                } => {
                    calls.spawn(Arc::clone(&inner).call(
                        id,
                        call,
                        tool,
                        arguments,
                        outgoing.clone(),
                    ));
                }
                FromHelper::Cancel { id: call } => {
                    inner.cancel(|request| request.connection == id && request.call == call);
                }
            }
        }
    };
    tokio::select! {
        () = read => {}
        () = write => {}
    }
    drop(connected);
}

/// The next message, or `None` when the connection ended or broke the rules.
async fn read_message(reader: &mut (impl AsyncBufReadExt + Unpin)) -> Option<FromHelper> {
    let mut line = Vec::new();
    let length = reader
        .take(MAX_LINE_IN)
        .read_until(b'\n', &mut line)
        .await
        .ok()?;
    if length == 0 || line.last() != Some(&b'\n') {
        return None;
    }
    serde_json::from_slice(&line).ok()
}

fn readable_name(name: &str) -> String {
    let name = readable_text(name, MAX_NAME_CHARS);
    if name.is_empty() {
        "An AI app".into()
    } else {
        name
    }
}

/// Text from outside, made safe to show: one line, no control or direction characters, short.
pub fn readable_text(text: &str, longest: usize) -> String {
    let cleaned: String = text
        .chars()
        .map(|character| {
            let hidden = character.is_control()
                || matches!(character, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}');
            if hidden { ' ' } else { character }
        })
        .collect();
    cleaned
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(longest)
        .collect()
}

// ---------------------------------------------------------------------------------------------
// The saved switch
// ---------------------------------------------------------------------------------------------

/// Off unless the file clearly says on.
fn load_enabled(path: &Path) -> bool {
    fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<AiConfig>(&bytes).ok())
        .is_some_and(|config| config.enabled)
}

fn save_enabled(path: &Path, enabled: bool) -> Result<(), SnaphubError> {
    let parent = path
        .parent()
        .ok_or_else(|| SnaphubError::Ai("The settings folder is unavailable".into()))?;
    fs::create_dir_all(parent).map_err(SnaphubError::ai)?;
    let bytes = serde_json::to_vec_pretty(&AiConfig {
        version: 1,
        enabled,
    })
    .map_err(SnaphubError::ai)?;
    let partial = path.with_extension("json.partial");
    fs::write(&partial, bytes)
        .and_then(|()| fs::rename(&partial, path))
        .map_err(|error| {
            let _ = fs::remove_file(&partial);
            SnaphubError::ai(error)
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::windows_pipe;
    use tokio::net::windows::named_pipe::NamedPipeClient;

    #[derive(Default)]
    struct Recorded {
        requests: Vec<AiRequestDto>,
        cancels: Vec<String>,
        opened: usize,
        statuses: Vec<AiStatusDto>,
    }

    struct TestHost(Arc<Mutex<Recorded>>);

    impl AiHost for TestHost {
        fn status_changed(&self, status: &AiStatusDto) {
            self.0.lock().unwrap().statuses.push(status.clone());
        }
        fn send_request(&self, request: &AiRequestDto) {
            self.0.lock().unwrap().requests.push(request.clone());
        }
        fn send_cancel(&self, id: &str) {
            self.0.lock().unwrap().cancels.push(id.into());
        }
        fn open_page(&self) -> Result<(), SnaphubError> {
            self.0.lock().unwrap().opened += 1;
            Ok(())
        }
        fn close_unseen_page(&self) {}
    }

    struct Fixture {
        service: AiControl,
        seen: Arc<Mutex<Recorded>>,
        pipe: String,
        folder: PathBuf,
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.folder);
        }
    }

    fn fixture() -> Fixture {
        let folder = std::env::temp_dir().join(format!("capkit-ai-{}", Uuid::new_v4()));
        let pipe = format!(r"\\.\pipe\capkit-ai-test-{}", Uuid::new_v4());
        let seen = Arc::new(Mutex::new(Recorded::default()));
        let service = AiControl::with_parts(
            Box::new(TestHost(Arc::clone(&seen))),
            folder.join("ai-control.json"),
            "capkit.exe".into(),
            Ok(pipe.clone()),
        );
        Fixture {
            service,
            seen,
            pipe,
            folder,
        }
    }

    async fn until(mut done: impl FnMut() -> bool) {
        for _ in 0..300 {
            if done() {
                return;
            }
            sleep(Duration::from_millis(10)).await;
        }
        panic!("it never happened");
    }

    async fn send(client: &mut BufReader<NamedPipeClient>, message: &FromHelper) {
        let mut line = serde_json::to_vec(message).unwrap();
        line.push(b'\n');
        client.write_all(&line).await.unwrap();
    }

    async fn receive(client: &mut BufReader<NamedPipeClient>) -> FromApp {
        let mut line = String::new();
        timeout(Duration::from_secs(5), client.read_line(&mut line))
            .await
            .unwrap()
            .unwrap();
        serde_json::from_str(&line).unwrap()
    }

    async fn joined(fixture: &Fixture) -> BufReader<NamedPipeClient> {
        let mut client = BufReader::new(windows_pipe::connect(&fixture.pipe).await.unwrap());
        send(
            &mut client,
            &FromHelper::Hello {
                protocol: PROTOCOL,
                client: AiClient {
                    name: "Test \u{202e}app\n".into(),
                    version: "1".into(),
                },
            },
        )
        .await;
        let service = fixture.service.clone();
        until(|| !service.status().clients.is_empty()).await;
        client
    }

    fn call(id: u64) -> FromHelper {
        FromHelper::Call {
            id,
            tool: "capkit_status".into(),
            arguments: Map::new(),
        }
    }

    fn text(value: &str) -> Vec<AiContent> {
        vec![AiContent::Text { text: value.into() }]
    }

    fn request_ids(seen: &Arc<Mutex<Recorded>>) -> Vec<String> {
        seen.lock()
            .unwrap()
            .requests
            .iter()
            .map(|request| request.id.clone())
            .collect()
    }

    #[tokio::test]
    async fn nothing_listens_until_it_is_turned_on() {
        let fixture = fixture();
        fixture.service.resume().await;
        assert_eq!(fixture.service.status().state, AiState::Off);
        assert!(windows_pipe::connect(&fixture.pipe).await.is_err());

        let status = fixture.service.set_enabled(true).await.unwrap();
        assert_eq!(status.state, AiState::Listening);
        let client = joined(&fixture).await;
        assert_eq!(fixture.service.status().clients, ["Test app"]);

        fixture.service.set_enabled(false).await.unwrap();
        assert!(fixture.service.status().clients.is_empty());
        assert!(windows_pipe::connect(&fixture.pipe).await.is_err());
        drop(client);

        // Straight back on, which needs the name to be free again.
        let status = fixture.service.set_enabled(true).await.unwrap();
        assert_eq!(status.state, AiState::Listening);
        assert!(load_enabled(&fixture.folder.join("ai-control.json")));
    }

    #[tokio::test]
    async fn a_call_waits_for_the_page_and_ends_once() {
        let fixture = fixture();
        fixture.service.set_enabled(true).await.unwrap();
        let mut client = joined(&fixture).await;
        send(&mut client, &call(7)).await;
        until(|| fixture.seen.lock().unwrap().opened == 1).await;
        assert!(request_ids(&fixture.seen).is_empty());

        fixture.service.page_ready();
        let id = request_ids(&fixture.seen).remove(0);
        assert_eq!(fixture.service.client_of(&id).unwrap(), "Test app");
        fixture.service.progress(&id, 0.5, "Half".into());
        assert_eq!(
            receive(&mut client).await,
            FromApp::Progress {
                id: 7,
                fraction: 0.5,
                message: "Half".into()
            }
        );
        fixture.service.respond(&id, false, text("done"));
        fixture.service.respond(&id, false, text("again"));
        assert_eq!(
            receive(&mut client).await,
            FromApp::Result {
                id: 7,
                is_error: false,
                content: text("done")
            }
        );
        assert!(fixture.service.client_of(&id).is_err());

        // The second answer went nowhere: the next message belongs to the next call.
        send(&mut client, &call(8)).await;
        until(|| request_ids(&fixture.seen).len() == 2).await;
        fixture
            .service
            .respond(&request_ids(&fixture.seen)[1], true, text("no"));
        assert_eq!(
            receive(&mut client).await,
            FromApp::Result {
                id: 8,
                is_error: true,
                content: text("no")
            }
        );
    }

    #[tokio::test]
    async fn cancelling_and_leaving_end_the_work() {
        let fixture = fixture();
        fixture.service.page_ready();
        fixture.service.set_enabled(true).await.unwrap();
        let mut client = joined(&fixture).await;
        send(&mut client, &call(1)).await;
        send(&mut client, &call(2)).await;
        until(|| request_ids(&fixture.seen).len() == 2).await;
        let ids = request_ids(&fixture.seen);

        send(&mut client, &FromHelper::Cancel { id: 1 }).await;
        until(|| fixture.seen.lock().unwrap().cancels.len() == 1).await;
        let cancelled = fixture.seen.lock().unwrap().cancels[0].clone();
        assert!(!fixture.service.is_live(&cancelled));
        assert_eq!(
            ids.iter().filter(|id| fixture.service.is_live(id)).count(),
            1
        );

        drop(client);
        until(|| fixture.seen.lock().unwrap().cancels.len() == 2).await;
        assert!(ids.iter().all(|id| !fixture.service.is_live(id)));
        assert!(fixture.service.status().clients.is_empty());
    }

    #[tokio::test]
    async fn closing_the_page_fails_its_calls_with_a_reason() {
        let fixture = fixture();
        fixture.service.page_ready();
        fixture.service.set_enabled(true).await.unwrap();
        let mut client = joined(&fixture).await;
        send(&mut client, &call(1)).await;
        until(|| request_ids(&fixture.seen).len() == 1).await;
        fixture.service.page_gone();
        let FromApp::Result { is_error, .. } = receive(&mut client).await else {
            panic!("expected a result");
        };
        assert!(is_error);
    }

    #[tokio::test]
    async fn rejects_strangers_and_too_many_calls() {
        let fixture = fixture();
        fixture.service.page_ready();
        fixture.service.set_enabled(true).await.unwrap();
        let mut stranger = BufReader::new(windows_pipe::connect(&fixture.pipe).await.unwrap());
        send(&mut stranger, &call(1)).await;
        let mut line = String::new();
        // The pipe closes, as an end or as an error, without an answer.
        let _ = timeout(Duration::from_secs(5), stranger.read_line(&mut line))
            .await
            .unwrap();
        assert!(line.is_empty());
        assert!(request_ids(&fixture.seen).is_empty());

        let mut client = joined(&fixture).await;
        for id in 0..=MAX_WAITING_CALLS as u64 {
            send(&mut client, &call(id)).await;
        }
        let FromApp::Result { id, is_error, .. } = receive(&mut client).await else {
            panic!("expected a result");
        };
        assert_eq!((id, is_error), (MAX_WAITING_CALLS as u64, true));
    }

    #[test]
    fn a_broken_settings_file_means_off() {
        let fixture = fixture();
        let path = fixture.folder.join("ai-control.json");
        assert!(!load_enabled(&path));
        save_enabled(&path, true).unwrap();
        assert!(load_enabled(&path));
        fs::write(&path, b"{\"enabled\": \"yes\"").unwrap();
        assert!(!load_enabled(&path));
    }

    #[test]
    fn names_are_safe_to_show() {
        assert_eq!(readable_name("  Claude\r\nCode  "), "Claude Code");
        assert_eq!(readable_name("\u{202e}\u{0007}"), "An AI app");
        assert_eq!(readable_name(&"a".repeat(500)).len(), MAX_NAME_CHARS);
    }
}
