use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Default)]
struct State {
    elapsed: Duration,
    active_since: Option<Instant>,
    started: bool,
    paused: bool,
    stopped: bool,
}

/// Capture time starts with the first screen frame and excludes every pause.
#[derive(Default)]
pub(super) struct RecordingClock(Mutex<State>);

impl RecordingClock {
    pub fn start(&self) {
        let mut state = self.0.lock().unwrap_or_else(|error| error.into_inner());
        if !state.started && !state.stopped {
            state.started = true;
            if !state.paused {
                state.active_since = Some(Instant::now());
            }
        }
    }

    pub fn set_paused(&self, paused: bool) {
        let mut state = self.0.lock().unwrap_or_else(|error| error.into_inner());
        if state.paused == paused || state.stopped {
            return;
        }
        state.paused = paused;
        if paused {
            if let Some(since) = state.active_since.take() {
                state.elapsed += since.elapsed();
            }
        } else if state.started {
            state.active_since = Some(Instant::now());
        }
    }

    pub fn is_paused(&self) -> bool {
        self.0
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .paused
    }

    pub fn active_span(&self) -> Option<(Duration, Duration)> {
        let state = self.0.lock().unwrap_or_else(|error| error.into_inner());
        state
            .active_since
            .map(|since| (state.elapsed, since.elapsed()))
    }

    pub fn active_time(&self) -> Option<Duration> {
        self.active_span().map(|(before, current)| before + current)
    }

    pub fn elapsed(&self) -> Duration {
        let state = self.0.lock().unwrap_or_else(|error| error.into_inner());
        state.elapsed
            + state
                .active_since
                .map_or(Duration::ZERO, |since| since.elapsed())
    }

    pub fn stop(&self) {
        let mut state = self.0.lock().unwrap_or_else(|error| error.into_inner());
        state.stopped = true;
        if let Some(since) = state.active_since.take() {
            state.elapsed += since.elapsed();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pauses_and_stops_freeze_the_shared_time() {
        let clock = RecordingClock::default();
        assert_eq!(clock.active_time(), None);
        clock.start();
        assert!(clock.active_time().is_some());
        clock.set_paused(true);
        let paused = clock.elapsed();
        assert_eq!(clock.active_time(), None);
        assert_eq!(clock.elapsed(), paused);
        clock.set_paused(false);
        assert!(clock.active_time().unwrap() >= paused);
        clock.stop();
        assert_eq!(clock.active_time(), None);
        assert!(clock.elapsed() >= paused);
    }
}
