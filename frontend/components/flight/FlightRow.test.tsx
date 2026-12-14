import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { cleanup, render } from "@testing-library/react";
import { JSDOM } from "jsdom";
import React from "react";

import FlightRow from "./FlightRow";
import { bookingToTicketProps } from "@/lib/ticket/bookingToTicketProps";
import type { FlightResult } from "@/lib/types";

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost" });
globalThis.window = dom.window as unknown as Window & typeof globalThis;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;
Object.defineProperty(globalThis, "navigator", { configurable: true, value: dom.window.navigator });
// FlightRow.tsx không import React (Next dùng JSX runtime mới); khi chạy test bằng tsx cần React toàn cục.
(globalThis as unknown as { React: typeof React }).React = React;

afterEach(() => cleanup());

const flight: FlightResult = {
  id: "f1",
  airline: "Vietjet Air",
  airlineCode: "VJ",
  flightNumber: "VJ123",
  departure: { airport: "HAN", airportName: "Nội Bài", city: "Hà Nội", time: "2026-12-17T21:55:00+07:00" },
  arrival: { airport: "SGN", airportName: "Tân Sơn Nhất", city: "TP.HCM", time: "2026-12-18T00:05:00+07:00" },
  duration: 130,
  stops: 0,
  price: { amount: 1_642_781, currency: "VND", source: "test" },
  fareBreakdown: { baseAmount: 890_000, taxesFees: 652_781, totalAmount: 1_642_781, currency: "VND" },
  priceUSD: 62,
  sources: ["test"],
};

describe("FlightRow — giá trên dòng gọn (điện thoại, khứ hồi 2 cột)", () => {
  it("hiện giá trọn gói đã gồm thuế phí (nghìn đ), không hiện giá gốc", () => {
    const { container } = render(<FlightRow f={flight} selected={false} onSelect={() => {}} dense />);
    const text = container.textContent || "";
    assert.ok(text.includes("1.643"), `phải có 1.643, thấy: ${text}`);
    assert.ok(!text.includes("890"), `không được hiện giá gốc 890, thấy: ${text}`);
  });
});

describe("bookingToTicketProps — mặt vé sau khi trả tiền", () => {
  const paidTicket = (ticketed?: boolean) =>
    bookingToTicketProps(
      {
        status: "paid",
        referenceCode: "APGVKA91",
        legs: [],
        passengers: [],
        total: 1_642_781,
        paid: { totalPaid: 1_642_781, paidAtIso: "2026-12-14T10:00:00+07:00", ticketed },
      },
      {},
    );

  it("chỉ báo đã xuất vé khi đơn thật sự đã xuất", () => {
    assert.equal(paidTicket(true).paid?.ticketed, true);
    assert.equal(paidTicket(false).paid?.ticketed, false);
    assert.equal(paidTicket(undefined).paid?.ticketed, false);
  });
});
