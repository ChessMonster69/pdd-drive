// Никнейм без управляющих символов и лишних пробелов, не длиннее 16 знаков
export const cleanName = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Игрок';
