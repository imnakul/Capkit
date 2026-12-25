//! `capkit-desktop.exe --mcp`: the small program an AI app starts to use CapKit.
//!
//! It speaks the Model Context Protocol on standard input and output and passes every tool call
//! to the running CapKit over the private pipe. It never opens a window, and it writes nothing
//! but protocol messages to standard output.

use std::{
    collections::HashMap,
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicU64, Ordering},
    },
};

use rmcp::{
    ErrorData, RoleServer, ServerHandler, ServiceExt,
    model::{
        CallToolRequestParams, CallToolResponse, CallToolResult, ContentBlock, Implementation,
        ListToolsResult, PaginatedRequestParams, ProgressNotificationParam, ServerCapabilities,
        ServerConfig, Tool,
    },
    service::{NotificationContext, Peer, RequestContext},
};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader},
    sync::mpsc,
};

use crate::{
    platform::windows_pipe,
    services::ai_control::{AiClient, AiContent, FromApp, FromHelper, PROTOCOL},
};

const TOOLS: &str = include_str!("../ai-tools.json");
const UNREACHABLE: &str = "CapKit isn't reachable. Ask the user to open CapKit and turn on Settings › AI control, then try again.";
const CLOSED: &str = "CapKit stopped answering while this was running. It may have been closed, updated, or AI control was turned off. Check capkit_status before trying again.";
const INSTRUCTIONS: &str = "CapKit takes screenshots and screen recordings on this computer and turns them into polished pictures (Studio image), videos (Studio video) and short motion films (Motion). \
Start with capkit_status. Call describe before the first edit of a project to get its exact fields. \
Every edit needs the version from the last read; if it is refused, the user changed something, so read again and keep their change. \
Look at a preview before exporting. Exports always go to a new file. \
The user is asked before each screenshot and recording; if they decline, do not ask again unless they tell you to.";

/// Serves until the AI app closes the connection.
pub fn run() -> ! {
    let served = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|error| error.to_string())
        .and_then(|runtime| runtime.block_on(serve()));
    // Standard input is read on a thread that cannot be interrupted, so leaving `main` would hang.
    match served {
        Ok(()) => std::process::exit(0),
        Err(error) => {
            eprintln!("SH-AI-002: {error}");
            std::process::exit(1)
        }
    }
}

async fn serve() -> Result<(), String> {
    let pipe = windows_pipe::pipe_name().map_err(|error| error.to_string())?;
    let helper = Helper::new(pipe)?;
    let running = helper
        .serve(rmcp::transport::stdio())
        .await
        .map_err(|error| error.to_string())?;
    running.waiting().await.map_err(|error| error.to_string())?;
    Ok(())
}

type Waiting = Mutex<Option<HashMap<u64, mpsc::UnboundedSender<FromApp>>>>;

/// One open connection to CapKit. `waiting` is `None` once it has closed.
struct Link {
    outgoing: mpsc::UnboundedSender<FromHelper>,
    waiting: Arc<Waiting>,
}

fn lock(
    waiting: &Waiting,
) -> std::sync::MutexGuard<'_, Option<HashMap<u64, mpsc::UnboundedSender<FromApp>>>> {
    waiting.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Link {
    fn open(stream: impl AsyncRead + AsyncWrite + Send + 'static, client: AiClient) -> Self {
        let (reader, mut writer) = tokio::io::split(stream);
        let (outgoing, mut queued) = mpsc::unbounded_channel::<FromHelper>();
        let waiting: Arc<Waiting> = Arc::new(Mutex::new(Some(HashMap::new())));
        let _ = outgoing.send(FromHelper::Hello {
            protocol: PROTOCOL,
            client,
        });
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
        let answers = Arc::clone(&waiting);
        let read = async move {
            let mut lines = BufReader::new(reader).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let Ok(message) = serde_json::from_str::<FromApp>(&line) else {
                    break;
                };
                let mut waiting = lock(&answers);
                let Some(waiting) = waiting.as_mut() else {
                    break;
                };
                match &message {
                    FromApp::Progress { id, .. } => {
                        if let Some(call) = waiting.get(id) {
                            let _ = call.send(message);
                        }
                    }
                    FromApp::Result { id, .. } => {
                        if let Some(call) = waiting.remove(id) {
                            let _ = call.send(message);
                        }
                    }
                }
            }
        };
        let closed = Arc::clone(&waiting);
        tokio::spawn(async move {
            tokio::select! {
                () = write => {}
                () = read => {}
            }
            // Dropping the senders wakes every call that still waits.
            lock(&closed).take();
        });
        Self { outgoing, waiting }
    }

    fn is_open(&self) -> bool {
        lock(&self.waiting).is_some()
    }

    /// Sends a call and returns where its progress and answer arrive.
    fn call(
        &self,
        id: u64,
        tool: String,
        arguments: serde_json::Map<String, serde_json::Value>,
    ) -> mpsc::UnboundedReceiver<FromApp> {
        let (sender, receiver) = mpsc::unbounded_channel();
        if let Some(waiting) = lock(&self.waiting).as_mut() {
            waiting.insert(id, sender);
            let _ = self.outgoing.send(FromHelper::Call {
                id,
                tool,
                arguments,
            });
        }
        receiver
    }

    fn cancel(&self, id: u64) {
        if let Some(waiting) = lock(&self.waiting).as_mut() {
            waiting.remove(&id);
        }
        let _ = self.outgoing.send(FromHelper::Cancel { id });
    }
}

#[derive(Clone)]
struct Helper {
    pipe: String,
    tools: Arc<Vec<Tool>>,
    link: Arc<tokio::sync::Mutex<Option<Arc<Link>>>>,
    next: Arc<AtomicU64>,
}

impl Helper {
    fn new(pipe: String) -> Result<Self, String> {
        Ok(Self {
            pipe,
            tools: Arc::new(serde_json::from_str(TOOLS).map_err(|error| error.to_string())?),
            link: Arc::default(),
            next: Arc::default(),
        })
    }

    /// The open connection, or a new one. `None` when CapKit is closed or the switch is off.
    async fn connect(&self, peer: &Peer<RoleServer>) -> Option<Arc<Link>> {
        let mut link = self.link.lock().await;
        if let Some(open) = link.as_ref().filter(|link| link.is_open()) {
            return Some(Arc::clone(open));
        }
        let stream = windows_pipe::connect(&self.pipe).await.ok()?;
        let client = peer
            .peer_info()
            .map(|info| AiClient {
                name: info
                    .client_info
                    .title
                    .clone()
                    .unwrap_or_else(|| info.client_info.name.clone()),
                version: info.client_info.version.clone(),
            })
            .unwrap_or_else(|| AiClient {
                name: String::new(),
                version: String::new(),
            });
        let opened = Arc::new(Link::open(stream, client));
        *link = Some(Arc::clone(&opened));
        Some(opened)
    }
}

fn failed(text: &str) -> CallToolResponse {
    CallToolResult::error(vec![ContentBlock::text(text)]).into()
}

fn answer(is_error: bool, content: Vec<AiContent>) -> CallToolResponse {
    let content = content
        .into_iter()
        .map(|item| match item {
            AiContent::Text { text } => ContentBlock::text(text),
            AiContent::Image { mime_type, data } => ContentBlock::image(data, mime_type),
        })
        .collect();
    if is_error {
        CallToolResult::error(content).into()
    } else {
        CallToolResult::success(content).into()
    }
}

impl ServerHandler for Helper {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build())
            .with_server_info(
                Implementation::new("capkit", env!("CARGO_PKG_VERSION")).with_title("CapKit"),
            )
            .with_instructions(INSTRUCTIONS)
    }

    /// Connecting now, rather than at the first call, lets Settings show who is there.
    async fn on_initialized(&self, context: NotificationContext<RoleServer>) {
        self.connect(&context.peer).await;
    }

    async fn list_tools(
        &self,
        _request: Option<PaginatedRequestParams>,
        _context: RequestContext<RoleServer>,
    ) -> Result<ListToolsResult, ErrorData> {
        Ok(ListToolsResult::with_all_items(self.tools.to_vec()))
    }

    async fn call_tool(
        &self,
        request: CallToolRequestParams,
        context: RequestContext<RoleServer>,
    ) -> Result<CallToolResponse, ErrorData> {
        if !self.tools.iter().any(|tool| tool.name == request.name) {
            return Err(ErrorData::invalid_params(
                format!("There is no tool called {}", request.name),
                None,
            ));
        }
        let Some(link) = self.connect(&context.peer).await else {
            return Ok(failed(UNREACHABLE));
        };
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let mut events = link.call(
            id,
            request.name.into_owned(),
            request.arguments.unwrap_or_default(),
        );
        let token = context.meta.get_progress_token();
        loop {
            tokio::select! {
                event = events.recv() => match event {
                    Some(FromApp::Progress { fraction, message, .. }) => {
                        if let Some(token) = token.clone() {
                            let _ = context
                                .peer
                                .notify_progress(
                                    ProgressNotificationParam::new(token, fraction)
                                        .with_total(1.0)
                                        .with_message(message),
                                )
                                .await;
                        }
                    }
                    Some(FromApp::Result { is_error, content, .. }) => {
                        return Ok(answer(is_error, content));
                    }
                    None => return Ok(failed(CLOSED)),
                },
                () = context.ct.cancelled() => {
                    link.cancel(id);
                    return Ok(failed("Cancelled."));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn client() -> AiClient {
        AiClient {
            name: "Test".into(),
            version: "1".into(),
        }
    }

    #[test]
    fn the_shipped_tool_list_is_usable() {
        let helper = Helper::new("unused".into()).unwrap();
        assert!(!helper.tools.is_empty());
        for tool in helper.tools.iter() {
            assert!(tool.description.is_some(), "{}", tool.name);
            assert_eq!(
                tool.input_schema.get("type").and_then(|kind| kind.as_str()),
                Some("object"),
                "{}",
                tool.name
            );
        }
    }

    #[tokio::test]
    async fn answers_reach_their_own_call_and_closing_wakes_the_rest() {
        let (near, far) = tokio::io::duplex(4096);
        let link = Link::open(near, client());
        let (reader, mut writer) = tokio::io::split(far);
        let mut lines = BufReader::new(reader).lines();
        let mut first = link.call(1, "a".into(), serde_json::Map::new());
        let mut second = link.call(2, "b".into(), serde_json::Map::new());
        for expected in ["hello", "\"a\"", "\"b\""] {
            let line = lines.next_line().await.unwrap().unwrap();
            assert!(line.contains(expected), "{line}");
        }
        let result = FromApp::Result {
            id: 2,
            is_error: false,
            content: vec![AiContent::Text { text: "ok".into() }],
        };
        let mut line = serde_json::to_vec(&result).unwrap();
        line.push(b'\n');
        writer.write_all(&line).await.unwrap();
        assert_eq!(second.recv().await, Some(result));
        assert!(second.recv().await.is_none());

        drop((lines, writer));
        let woken = tokio::time::timeout(Duration::from_secs(5), first.recv()).await;
        assert_eq!(woken.unwrap(), None);
        assert!(!link.is_open());
        // A call on a closed connection ends at once instead of waiting for ever.
        let mut late = link.call(3, "c".into(), serde_json::Map::new());
        assert!(late.recv().await.is_none());
    }
}
