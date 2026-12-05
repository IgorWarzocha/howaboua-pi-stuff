export const LIVE_VOICE_REQUIRED_USER_MESSAGE =
  "Pi Pet requires Pi Live Voice 0.1.0 or newer. Run pi install npm:@howaboua/pi-live-voice, then /reload.";

export const LIVE_VOICE_REQUIRED_TOOL_MESSAGE =
  "Pi Live Voice 0.1.0 or newer is unavailable. Ask the user to run `pi install npm:@howaboua/pi-live-voice`, then `/reload`.";

export class LiveVoiceUnavailableError extends Error {
  override name = "LiveVoiceUnavailableError";

  constructor() {
    super(LIVE_VOICE_REQUIRED_USER_MESSAGE);
  }
}

export function isMissingLiveVoice(error: unknown): boolean {
  if (error instanceof LiveVoiceUnavailableError) return true;
  if (!(error instanceof Error)) return false;
  if (
    error.message.startsWith("@howaboua/pi-live-voice LAN service is unavailable.") ||
    error.message.startsWith("Pi Voice is unavailable") ||
    error.message.startsWith("GipPity Control is unavailable")
  )
    return true;
  const code = (error as NodeJS.ErrnoException).code;
  return (
    (code === "ERR_MODULE_NOT_FOUND" || code === "ERR_PACKAGE_PATH_NOT_EXPORTED") &&
    error.message.includes("@howaboua/pi-live-voice")
  );
}
