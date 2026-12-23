use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CircuitState {
    Closed,
    Open,
    HalfOpen,
}

impl CircuitState {
    pub fn as_str(&self) -> &'static str {
        match self {
            CircuitState::Closed => "closed",
            CircuitState::Open => "open",
            CircuitState::HalfOpen => "half_open",
        }
    }
}

#[derive(Debug)]
struct CircuitEntry {
    state: CircuitState,
    consecutive_failures: i32,
    opened_at: Option<Instant>,
}

impl Default for CircuitEntry {
    fn default() -> Self {
        Self {
            state: CircuitState::Closed,
            consecutive_failures: 0,
            opened_at: None,
        }
    }
}

/// Thread-safe per-model sliding-window RPM rate limiter and circuit breaker.
pub struct ModelGuard {
    rpm_windows: Mutex<HashMap<String, VecDeque<Instant>>>,
    circuits: Mutex<HashMap<String, CircuitEntry>>,
    failure_threshold: i32,
    cooldown: Duration,
}

impl ModelGuard {
    pub fn new(failure_threshold: i32, cooldown_secs: u64) -> Self {
        Self {
            rpm_windows: Mutex::new(HashMap::new()),
            circuits: Mutex::new(HashMap::new()),
            failure_threshold: failure_threshold.max(1),
            cooldown: Duration::from_secs(cooldown_secs.max(5)),
        }
    }

    /// Checks and consumes 1 token from the 60-second sliding window for `model_name`.
    pub fn check_rate_limit(&self, model_name: &str, rpm_limit: i32) -> Result<(), String> {
        if rpm_limit <= 0 {
            return Ok(());
        }
        let now = Instant::now();
        let cutoff = now - Duration::from_secs(60);
        let mut map = self.rpm_windows.lock().expect("rpm mutex poisoned");
        let queue = map.entry(model_name.to_string()).or_default();
        while let Some(&front) = queue.front() {
            if front < cutoff {
                queue.pop_front();
            } else {
                break;
            }
        }
        if queue.len() >= rpm_limit as usize {
            return Err(format!(
                "模型 {} 触发 RPM 限流 ({}/min)",
                model_name, rpm_limit
            ));
        }
        queue.push_back(now);
        Ok(())
    }

    /// Returns whether a call is currently allowed by the circuit breaker.
    pub fn allow_request(&self, model_name: &str) -> Result<CircuitState, String> {
        let mut map = self.circuits.lock().expect("circuit mutex poisoned");
        let entry = map.entry(model_name.to_string()).or_default();
        match entry.state {
            CircuitState::Closed => Ok(CircuitState::Closed),
            CircuitState::HalfOpen => Ok(CircuitState::HalfOpen),
            CircuitState::Open => {
                if let Some(opened_at) = entry.opened_at {
                    if opened_at.elapsed() >= self.cooldown {
                        entry.state = CircuitState::HalfOpen;
                        return Ok(CircuitState::HalfOpen);
                    }
                    let remain = self.cooldown.saturating_sub(opened_at.elapsed()).as_secs();
                    return Err(format!(
                        "模型 {} 熔断器处于 OPEN 状态（剩余冷却 {}s）",
                        model_name, remain
                    ));
                }
                entry.state = CircuitState::HalfOpen;
                Ok(CircuitState::HalfOpen)
            }
        }
    }

    /// Records a successful call or health probe; closes the circuit breaker.
    pub fn record_success(&self, model_name: &str) -> (CircuitState, i32) {
        let mut map = self.circuits.lock().expect("circuit mutex poisoned");
        let entry = map.entry(model_name.to_string()).or_default();
        entry.state = CircuitState::Closed;
        entry.consecutive_failures = 0;
        entry.opened_at = None;
        (entry.state, entry.consecutive_failures)
    }

    /// Records a failure; opens the circuit if consecutive failures reach threshold.
    pub fn record_failure(&self, model_name: &str) -> (CircuitState, i32) {
        let mut map = self.circuits.lock().expect("circuit mutex poisoned");
        let entry = map.entry(model_name.to_string()).or_default();
        entry.consecutive_failures += 1;
        if entry.consecutive_failures >= self.failure_threshold {
            entry.state = CircuitState::Open;
            entry.opened_at = Some(Instant::now());
        }
        (entry.state, entry.consecutive_failures)
    }

    /// Resets circuit state manually (e.g. when operator marks model healthy).
    pub fn reset(&self, model_name: &str) {
        let mut map = self.circuits.lock().expect("circuit mutex poisoned");
        map.remove(model_name);
    }
}

#[cfg(test)]
mod tests {
    use super::{CircuitState, ModelGuard};

    #[test]
    fn rate_limiter_blocks_over_rpm() {
        let guard = ModelGuard::new(3, 30);
        assert!(guard.check_rate_limit("m1", 2).is_ok());
        assert!(guard.check_rate_limit("m1", 2).is_ok());
        assert!(guard.check_rate_limit("m1", 2).is_err());
    }

    #[test]
    fn circuit_breaker_opens_after_threshold_and_recovers() {
        let guard = ModelGuard::new(2, 30);
        assert_eq!(guard.allow_request("m1").unwrap(), CircuitState::Closed);
        assert_eq!(guard.record_failure("m1"), (CircuitState::Closed, 1));
        assert_eq!(guard.record_failure("m1"), (CircuitState::Open, 2));
        assert!(guard.allow_request("m1").is_err());
        assert_eq!(guard.record_success("m1"), (CircuitState::Closed, 0));
        assert_eq!(guard.allow_request("m1").unwrap(), CircuitState::Closed);
    }
}
