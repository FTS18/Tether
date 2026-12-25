use axum::body::Body;
use axum::extract::ws::{Message as AxumMsg, WebSocket, WebSocketUpgrade};
use axum::http::{header, HeaderValue, Request, StatusCode};
use axum::response::{IntoResponse, Response};
use futures_util::{SinkExt, StreamExt};
use tokio_tungstenite::connect_async;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message as TungMsg;

use crate::server::state::AppState;

pub fn is_websocket_upgrade(req: &Request<Body>) -> bool {
    req.headers()
        .get(header::UPGRADE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
}

pub async fn try_proxy_http(
    state: &AppState,
    path_and_query: &str,
    accept: Option<String>,
) -> Option<Response> {
    let base = state.settings.vite_dev_url.as_deref()?;
    let url = format!("{base}{path_and_query}");

    let mut builder = state.http_client.get(url);
    if let Some(acc) = accept {
        builder = builder.header("Accept", acc);
    }

    let upstream = builder.send().await.ok()?;
    let status = StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::OK);
    let ct = upstream.headers().get(header::CONTENT_TYPE).cloned();
    let bytes = upstream.bytes().await.ok()?;

    let mut resp = Response::new(Body::from(bytes));
    *resp.status_mut() = status;
    if let Some(val) = ct {
        resp.headers_mut().insert(header::CONTENT_TYPE, val);
    }
    resp.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-cache, no-store, must-revalidate"),
    );
    Some(resp)
}

pub async fn proxy_vite_ws(
    ws: WebSocketUpgrade,
    base_http_url: String,
    path_and_query: String,
    protocol: Option<String>,
) -> Response {
    let ws_builder = if let Some(ref proto) = protocol {
        ws.protocols([proto.clone()])
    } else {
        ws
    };
    ws_builder.on_upgrade(move |client_ws| async move {
        let ws_base = base_http_url
            .replacen("https://", "wss://", 1)
            .replacen("http://", "ws://", 1);
        let target_url = format!("{ws_base}{path_and_query}");
        let Ok(mut upstream_req) = target_url.into_client_request() else {
            return;
        };
        if let Some(proto) = protocol {
            if let Ok(hv) = proto.parse() {
                upstream_req
                    .headers_mut()
                    .insert("Sec-WebSocket-Protocol", hv);
            }
        }
        let Ok((upstream_ws, _)) = connect_async(upstream_req).await else {
            return;
        };
        bridge_ws(client_ws, upstream_ws).await;
    })
}

async fn bridge_ws(
    client_ws: WebSocket,
    upstream_ws: tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
) {
    let (mut c_tx, mut c_rx) = client_ws.split();
    let (mut u_tx, mut u_rx) = upstream_ws.split();

    loop {
        tokio::select! {
            from_c = c_rx.next() => {
                match from_c {
                    Some(Ok(AxumMsg::Text(t))) => {
                        if u_tx.send(TungMsg::Text(t.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(AxumMsg::Binary(b))) => {
                        if u_tx.send(TungMsg::Binary(b)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(AxumMsg::Close(_))) | None => break,
                    _ => {}
                }
            }
            from_u = u_rx.next() => {
                match from_u {
                    Some(Ok(TungMsg::Text(t))) => {
                        if c_tx.send(AxumMsg::Text(t.to_string().into())).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(TungMsg::Binary(b))) => {
                        if c_tx.send(AxumMsg::Binary(b)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(TungMsg::Close(_))) | None => break,
                    _ => {}
                }
            }
        }
    }
}

pub fn dev_hmr_offline_response() -> Response {
    (StatusCode::BAD_GATEWAY, "Vite dev server offline").into_response()
}
