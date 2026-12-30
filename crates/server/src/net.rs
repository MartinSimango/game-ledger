//! Addresses other devices on the network can use to reach this server.

use std::net::IpAddr;

/// Wi-Fi and Ethernet come before virtual bridges (Docker, VMs, WSL, VPNs).
fn rank(name: &str) -> u8 {
    let physical = if cfg!(windows) {
        // Windows shows names like "Wi-Fi" and "Ethernet 2"; Hyper-V and WSL add "vEthernet (…)".
        let name = name.to_lowercase();
        name.starts_with("wi-fi") || name.starts_with("wlan") || name.starts_with("ethernet")
    } else {
        ["en", "eth", "wl"].iter().any(|p| name.starts_with(p))
    };
    if physical { 0 } else { 1 }
}

pub fn lan_urls(port: u16) -> Vec<String> {
    let mut urls: Vec<(u8, String)> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|i| match i.ip() {
            IpAddr::V4(ip) if !ip.is_loopback() => {
                // An adapter that found no network gives itself a 169.254 address, which is no use to anyone.
                let rank = if ip.is_link_local() { 2 } else { rank(&i.name) };
                Some((rank, format!("http://{ip}:{port}")))
            }
            _ => None,
        })
        .collect();
    urls.sort();
    urls.into_iter().map(|(_, url)| url).collect()
}
