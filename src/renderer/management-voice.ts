import type { VoiceSnapshot } from "../main/voice/voice-service";

const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]!));

export function renderVoicePage(snapshot: VoiceSnapshot | undefined, name: string): string {
  if (!snapshot) return '<header class="panel-heading"><h1 id="page-title" tabindex="-1">VOICE</h1></header><p role="status">正在读取语音…</p>';
  const playing = snapshot.playingClipId;
  const muted = !snapshot.settings.enabled || snapshot.settings.volume === 0;
  const state = snapshot.pendingLocale ? `正在下载${snapshot.pendingLocale}，可用片段会逐步生效` : snapshot.status === "PARTIAL" ? "部分语音未下载，可继续试听或重试" : snapshot.status === "READY" ? "已下载" : "尚未下载语音，角色仍可正常使用";
  const textKey = ({ "日语": "日文", "英语": "英文", "韩语": "韩文", "中文-普通话": "中文" } as Record<string, string>)[snapshot.actualLocale ?? ""] ?? snapshot.actualLocale ?? "中文";
  return `<header class="panel-heading"><div><h1 id="page-title" tabindex="-1">VOICE</h1><h2 class="voice-character">${escape(name)}</h2></div></header>
    <div class="voice-toolbar"><label for="voice-locale">配音语种</label><select id="voice-locale"><option value="" ${snapshot.actualLocale ? "" : "selected"} disabled>请选择语种下载</option>${snapshot.locales.map(locale => `<option value="${escape(locale)}" ${locale === snapshot.actualLocale ? "selected" : ""}>${escape(locale)}</option>`).join("")}</select>
    <button data-voice-command="${snapshot.pendingLocale ? "cancel" : "download"}">${snapshot.pendingLocale ? "取消下载" : snapshot.status === "READY" ? "检查资源" : "下载 / 修复"}</button></div>
    <p class="quiet" role="status">${escape(state)}${snapshot.reason ? ` · ${escape(snapshot.reason)}` : ""}</p>
    ${snapshot.pendingLocale ? "" : snapshot.interruptedLocales.map(locale => `<p class="quiet" role="status">${escape(locale)}语音下载已中断，已下载片段保留。<button data-voice-resume="${escape(locale)}">继续下载</button></p>`).join("")}
    ${muted ? '<p class="quiet">语音已静音。请在 <button class="voice-settings-link" data-action="system">SYSTEM · 系统</button> 启用语音或调整音量。</p>' : ""}
    ${snapshot.dnd ? '<p class="quiet">勿扰中，仅手动试听</p>' : ""}${snapshot.error ? `<p class="error" role="status">${escape(snapshot.error)}</p>` : ""}
    <div class="scroll voice-list">${snapshot.clips.length ? snapshot.clips.map(clip => {
      const text = clip.texts[textKey];
      const chinese = clip.texts["中文"];
      return `<div class="voice-row"><button class="voice-play" id="voice-play-${escape(clip.id)}" data-voice-play="${escape(clip.id)}" aria-label="${playing === clip.id ? "停止" : "播放"}${escape(clip.title)}" aria-pressed="${playing === clip.id}" ${clip.ready ? "" : "disabled"}><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">${playing === clip.id ? '<path d="M5 5h10v10H5z"/>' : '<path d="M6 3l11 7-11 7z"/>'}</svg></button><details data-voice-detail="${escape(clip.id)}"><summary id="voice-detail-${escape(clip.id)}">${escape(clip.title || "语音")}${clip.ready ? "" : ' <span class="quiet">未下载</span>'}</summary><div class="voice-text"><p>${escape(text || "此语种未提供原文")}</p>${textKey !== "中文" ? `<p class="quiet">${escape(chinese || "未提供翻译")}</p>` : chinese ? "" : '<p class="quiet">未提供翻译</p>'}${clip.condition ? `<p class="quiet">原作条件：${escape(clip.condition)}</p>` : ""}</div></details></div>`;
    }).join("") : '<p class="quiet">暂无可用语音。来源解析失败时可稍后重试。</p>'}</div>`;
}

export function renderVoiceSettings(snapshot: VoiceSnapshot | undefined): string {
  if (!snapshot) return '<section class="voice-settings"><h2>语音</h2><p>正在读取语音设置…</p></section>';
  const s = snapshot.settings, volume = Math.round(s.volume * 100);
  const locales = [...new Set(["中文-普通话", "日语", "英语", "韩语", ...snapshot.locales, s.defaultLocale])];
  return `<section class="voice-settings"><h2>语音</h2><label><input id="voice-enabled" type="checkbox" ${s.enabled ? "checked" : ""}> 语音总开关</label>
    <div class="voice-volume"><label for="voice-volume">音量</label><input id="voice-volume" type="range" min="0" max="100" value="${volume}" aria-label="语音音量"><output id="voice-volume-value" for="voice-volume">${volume}%</output></div>
    <label><input id="voice-auto-chat" type="checkbox" ${s.autoChatEnabled ? "checked" : ""}> 主动交谈 · 每 3～5 分钟</label>
    <div class="voice-default"><label for="voice-default-locale">默认语种</label><select id="voice-default-locale">${locales.map(locale => `<option value="${escape(locale)}" ${locale === s.defaultLocale ? "selected" : ""}>${escape(locale)}</option>`).join("")}</select></div>
    <p class="quiet">默认语种仅自动处理当前继承设置的角色，下载完成后切换。</p><button data-voice-command="stop" ${snapshot.playingClipId ? "" : "disabled"}>停止当前语音</button></section>`;
}
