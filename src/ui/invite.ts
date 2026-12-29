import QRCode from 'qrcode';
import { escapeHtml } from './theme';

/** The link players open: game code in the query, password after # so it never reaches the server. */
export function inviteLink(base: string, gameId: string, password: string): string {
  return `${base}?game=${encodeURIComponent(gameId)}${password ? `#key=${encodeURIComponent(password)}` : ''}`;
}

export function renderInvite(link: string, gameId: string, password: string, localhostWarning: boolean): string {
  return `
  <div class="modal-backdrop" data-action="close-invite">
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="invite-title" data-stop>
      <button class="modal-close" data-action="close-invite" aria-label="Close">×</button>
      <h2 id="invite-title" class="modal-title">Invite players</h2>
      <p class="muted">Scan with a phone camera, or share the link.${password ? ' It includes the password.' : ' This game has no password, so anyone who knows the game code can join.'}</p>
      <div class="qr" id="invite-qr" aria-label="QR code for the invite link"></div>
      <div class="invite-link">
        <input id="invite-link" type="text" readonly value="${escapeHtml(link)}" aria-label="Invite link"/>
        <button class="btn small primary" data-action="copy-invite">Copy</button>
      </div>
      <dl class="invite-facts">
        <div><dt>Game code</dt><dd>${escapeHtml(gameId)}</dd></div>
        ${password ? `<div><dt>Password</dt><dd>${escapeHtml(password)}</dd></div>` : ''}
      </dl>
      ${localhostWarning ? '<p class="warn-note">This computer couldn\'t find its network address, so the link may only work here.</p>' : ''}
    </div>
  </div>`;
}

export async function fillQr(link: string) {
  const el = document.getElementById('invite-qr');
  if (!el) return;
  el.innerHTML = await QRCode.toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#2a1f15', light: '#fffaf0' } });
}

/** Copy that also works on plain-http LAN addresses, where the Clipboard API is unavailable. */
export async function copyText(input: HTMLInputElement): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(input.value);
      return true;
    }
  } catch {
    // fall back below
  }
  input.select();
  return document.execCommand('copy');
}
