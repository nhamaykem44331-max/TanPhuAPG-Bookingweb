// Giờ làm việc của phòng vé + câu hẹn gọi lại (thiết kế mục 5 công cụ 6, chốt 10/12/2026).
//
// Câu hẹn do MÁY CHỦ tính rồi đưa cho model đọc lại — model không tự tính giờ.
// Trong giờ: hẹn gọi trong 30 phút. Ngoài giờ: hẹn sáng ngày làm việc kế tiếp + hotline.
// Chưa xét ngày lễ/Tết (không có lịch nghỉ trong hệ thống).

export interface WorkingHours {
  /** Thứ trong tuần có làm việc: 1 = thứ Hai … 6 = thứ Bảy, 0 = Chủ nhật. */
  days: number[];
  /** Phút tính từ 0h (giờ Việt Nam). */
  openMinutes: number;
  closeMinutes: number;
  /** Trong giờ làm: hứa gọi lại trong bấy nhiêu phút. */
  callbackMinutes: number;
}

export const DEFAULT_WORKING_HOURS: WorkingHours = {
  days: [1, 2, 3, 4, 5, 6],
  openMinutes: 8 * 60,
  closeMinutes: 17 * 60 + 30,
  callbackMinutes: 30,
};

const HOTLINE = "0918.752.686";
const VN_OFFSET_MS = 7 * 60 * 60 * 1000; // Việt Nam UTC+7, không đổi giờ mùa.
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ["Chủ nhật", "thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy"];

export interface CallbackPromise {
  withinHours: boolean;
  /** Hạn nhân viên phải gọi — quá mốc này màn "Khách cần gọi lại" tô đỏ. */
  dueAt: Date;
  /** Câu hẹn để bot đọc cho khách. */
  message: string;
}

/** "Đồng hồ treo tường" Việt Nam của một thời điểm (đọc bằng các hàm getUTC*). */
function toVnClock(instant: Date): Date {
  return new Date(instant.getTime() + VN_OFFSET_MS);
}

function fromVnClock(vnClock: Date): Date {
  return new Date(vnClock.getTime() - VN_OFFSET_MS);
}

function formatHour(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

export function callbackPromise(
  now: Date,
  hours: WorkingHours = DEFAULT_WORKING_HOURS,
): CallbackPromise {
  const vn = toVnClock(now);
  const minutesNow = vn.getUTCHours() * 60 + vn.getUTCMinutes();
  const isWorkingDay = hours.days.includes(vn.getUTCDay());

  if (isWorkingDay && minutesNow >= hours.openMinutes && minutesNow < hours.closeMinutes) {
    return {
      withinHours: true,
      dueAt: new Date(now.getTime() + hours.callbackMinutes * 60_000),
      message: `Nhân viên sẽ gọi lại anh/chị trong khoảng ${hours.callbackMinutes} phút ạ.`,
    };
  }

  // Ngoài giờ: tìm phiên làm việc kế tiếp. Hôm nay còn chưa mở cửa thì chính là hôm nay.
  const startOfVnDay = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
  let offsetDays = isWorkingDay && minutesNow < hours.openMinutes ? 0 : 1;
  // Tối đa 7 ngày là chắc chắn gặp ngày làm việc (nếu cấu hình không rỗng).
  while (offsetDays <= 7) {
    const day = new Date(startOfVnDay + offsetDays * DAY_MS);
    if (hours.days.includes(day.getUTCDay())) break;
    offsetDays++;
  }
  const openVn = new Date(startOfVnDay + offsetDays * DAY_MS + hours.openMinutes * 60_000);
  const dueAt = fromVnClock(new Date(openVn.getTime() + hours.callbackMinutes * 60_000));

  const dayLabel =
    offsetDays === 0
      ? "sáng nay"
      : offsetDays === 1
        ? "sáng mai"
        : `sáng ${WEEKDAY_LABELS[openVn.getUTCDay()]} (${openVn.getUTCDate()}/${openVn.getUTCMonth() + 1})`;

  return {
    withinHours: false,
    dueAt,
    message: `Hiện đang ngoài giờ làm việc, nhân viên sẽ gọi lại anh/chị ${dayLabel} từ ${formatHour(hours.openMinutes)}. Nếu cần gấp, anh/chị gọi hotline ${HOTLINE} ạ.`,
  };
}
