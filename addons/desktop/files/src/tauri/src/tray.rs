//! A taskbar icon (the menu bar on macOS) that opens a small pop-up. It is on when `app.trayIcon` is in
//! tauri.conf.json. The pop-up is src/Tray.svelte. While it is on, closing the main window leaves the app running;
//! Quit is in the icon's right-click menu.
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
use tauri::window::Color;
use tauri::{App, AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

const MAIN_WINDOW: &str = "main";
const TRAY_ID: &str = "main";
const POPUP_WINDOW: &str = "tray";
const POPUP_PAGE: &str = "tray.html";
const POPUP_WIDTH: f64 = 320.0;
const POPUP_HEIGHT: f64 = 180.0;
/// --color-app from src/styles/theme.css, so the pop-up never flashes white while its page loads.
const POPUP_BACKGROUND: Color = Color(5, 5, 8, 255);
const SCREEN_MARGIN: f64 = 8.0;
const MENU_POPUP: &str = "popup";
const MENU_OPEN: &str = "open";
const MENU_QUIT: &str = "quit";
/// A click on the icon takes focus from an open pop-up, which hides it. That same click must not open it again.
const REOPEN_DELAY: Duration = Duration::from_millis(300);

/// When the pop-up was last hidden.
struct HiddenAt(Mutex<Option<Instant>>);

/// Connects the icon to its pop-up and menu. Does nothing in apps without one.
pub fn setup(app: &App) -> tauri::Result<()> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return Ok(()) };
    app.manage(HiddenAt(Mutex::new(None)));

    let name = &app.package_info().name;
    let menu = Menu::new(app)?;
    // Linux panels report no clicks on the icon, only on its menu.
    if cfg!(target_os = "linux") {
        menu.append(&MenuItem::with_id(app, MENU_POPUP, "Show", true, None::<&str>)?)?;
    }
    menu.append(&MenuItem::with_id(app, MENU_OPEN, format!("Open {name}"), true, None::<&str>)?)?;
    menu.append(&MenuItem::with_id(app, MENU_QUIT, format!("Quit {name}"), true, None::<&str>)?)?;
    tray.set_menu(Some(menu))?;
    tray.set_show_menu_on_left_click(false)?;

    tray.on_menu_event(|app, event| match event.id().as_ref() {
        MENU_POPUP => open_popup(app, app.cursor_position().unwrap_or_default()),
        MENU_OPEN => show_main(app),
        MENU_QUIT => app.exit(0),
        _ => {}
    });
    tray.on_tray_icon_event(|tray, event| {
        let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, rect, .. } = event else { return };
        let corner = rect.position.to_physical::<f64>(1.0);
        let size = rect.size.to_physical::<f64>(1.0);
        open_popup(tray.app_handle(), PhysicalPosition::new(corner.x + size.width / 2.0, corner.y));
    });

    if let Some(main) = app.get_webview_window(MAIN_WINDOW) {
        let window = main.clone();
        main.on_window_event(move |event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        });
    }
    Ok(())
}

/// Brings the main window back, whether it was hidden, minimized or behind others.
pub fn show_main(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else { return };
    let _ = window.show();
    let _ = window.unminimize();
    let _ = window.set_focus();
}

/// What the pop-up's button calls. The pop-up hides itself when it loses focus to the main window.
#[tauri::command]
pub fn open_main(app: AppHandle) {
    show_main(&app);
}

/// Opens the pop-up next to a point on the screen. Windows can't create a window from inside an event, hence the task.
fn open_popup(app: &AppHandle, anchor: PhysicalPosition<f64>) {
    let just_hidden = app.state::<HiddenAt>().0.lock().is_ok_and(|at| at.is_some_and(|at| at.elapsed() < REOPEN_DELAY));
    if just_hidden {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Err(error) = show_popup(&app, anchor) {
            eprintln!("The taskbar pop-up could not open: {error}");
        }
    });
}

fn show_popup(app: &AppHandle, anchor: PhysicalPosition<f64>) -> tauri::Result<()> {
    let popup = match app.get_webview_window(POPUP_WINDOW) {
        Some(popup) => popup,
        None => create_popup(app)?,
    };
    if let Some(monitor) = app.monitor_from_point(anchor.x, anchor.y)?.or(app.primary_monitor()?) {
        // Above the point and kept inside the area the taskbar leaves free, so it fits whichever edge the taskbar is on.
        let area = monitor.work_area();
        let margin = SCREEN_MARGIN * monitor.scale_factor();
        let (width, height) = (POPUP_WIDTH * monitor.scale_factor(), POPUP_HEIGHT * monitor.scale_factor());
        let (left, top) = (f64::from(area.position.x) + margin, f64::from(area.position.y) + margin);
        let right = f64::from(area.position.x) + f64::from(area.size.width) - width - margin;
        let bottom = f64::from(area.position.y) + f64::from(area.size.height) - height - margin;
        let x = (anchor.x - width / 2.0).min(right).max(left);
        let y = (anchor.y - height).min(bottom).max(top);
        popup.set_position(PhysicalPosition::new(x, y))?;
    }
    popup.show()?;
    popup.set_focus()
}

fn create_popup(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let popup = WebviewWindowBuilder::new(app, POPUP_WINDOW, WebviewUrl::App(POPUP_PAGE.into()))
        .title(&app.package_info().name)
        .inner_size(POPUP_WIDTH, POPUP_HEIGHT)
        .background_color(POPUP_BACKGROUND)
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .visible(false)
        .build()?;
    let window = popup.clone();
    popup.on_window_event(move |event| {
        if let WindowEvent::Focused(false) = event {
            let _ = window.hide();
            if let Ok(mut at) = window.state::<HiddenAt>().0.lock() {
                *at = Some(Instant::now());
            }
        }
    });
    Ok(popup)
}
