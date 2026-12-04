export const TRIAL_COUNTS = [4, 8, 12, 16, 20, 24];
export const MIN_RATE = 8000;
export const MAX_RATE = 96000;
export const MAX_DURATION = 15;
export const TARGET_RMS = 0.12;
// 与整体电平匹配一致的静音门槛：合并声道 RMS 低于该值视为静音
export const SILENCE_RMS = 1e-4;
// 校准段最短时长（秒），短于该长度的 RMS 量测不可靠
export const MIN_CALIBRATION_DURATION = 0.05;
// 全流程瞬时峰值上限：满幅的 96%
export const PEAK_LIMIT = 0.96;
