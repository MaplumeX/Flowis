use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug)]
struct Bucket {
    timestamps: Vec<Instant>,
}

pub struct RateLimiter {
    max_requests: usize,
    window: Duration,
    buckets: Mutex<HashMap<IpAddr, Bucket>>,
}

impl RateLimiter {
    pub fn new(max_requests: usize, window: Duration) -> Self {
        Self {
            max_requests,
            window,
            buckets: Mutex::new(HashMap::new()),
        }
    }

    pub fn auth_default() -> Self {
        Self::new(20, Duration::from_secs(15 * 60))
    }

    pub fn check_and_record(&self, ip: IpAddr) -> bool {
        let now = Instant::now();
        let cutoff = now.checked_sub(self.window).unwrap_or(now);
        let Ok(mut map) = self.buckets.lock() else {
            return true;
        };

        // Light opportunistic pruning prevents unbounded growth under distributed scanning.
        if map.len() > 2048 {
            map.retain(|_, b| b.timestamps.iter().any(|&t| t >= cutoff));
        }

        let entry = map.entry(ip).or_insert_with(|| Bucket {
            timestamps: Vec::with_capacity(self.max_requests.min(16)),
        });
        entry.timestamps.retain(|&t| t >= cutoff);
        if entry.timestamps.len() >= self.max_requests {
            return false;
        }
        entry.timestamps.push(now);
        true
    }
}
