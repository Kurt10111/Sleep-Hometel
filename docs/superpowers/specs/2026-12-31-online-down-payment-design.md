# Online booking: 50% down payment with proof of payment

## Why
Guests who book online today pay nothing up front, so a pending hold costs them nothing and can block a room for free. The hotel wants a 50% down payment (DP) with a receipt before an online booking holds a room.

## What the guest sees
1. Picks a room and fills in details (unchanged).
2. Taps **Review**: a popup says a **50% down payment** (₱X) is required to book; the balance (₱Y) is paid at check-in; the DP is non-refundable.
3. The confirm sheet shows the payment methods the superadmin switched **on**: each with QR code, account name and number.
4. Guest uploads the receipt screenshot. The browser reads the **reference number** from the image (OCR, on the phone, no outside service) and fills the field; the guest can correct it.
5. **Confirm and reserve** sends the booking and the proof together. The room is held as **pending** (unchanged flow).
6. If no method is on, online booking is paused with "Online payment isn't available right now" and the contact links.

## Superadmin
Settings → **Payment methods**: GCash, Maya, Bank transfer pre-listed. Per method: account name, number (and bank name for bank transfer), QR image upload, On/Off. A method can only be switched on with an account name and number. **DP percent** (default 50) is a setting.

## Owner / staff
Booking details → **Payment proof**: receipt image, reference no., method, DP amount, status. **Verify** records the DP as a payment (kind `down_payment`, with the reference no.); **Reject** marks the proof invalid. Confirming the booking stays a separate step. The Bookings list flags bookings whose proof waits for checking.

## Decisions
- Receipt images are **private**: stored outside the public uploads folder and served only to signed-in staff who can see that booking. QR codes are public (guests must see them).
- A reference number already used on another non-rejected proof is refused (409).
- Files: JPG/PNG/WebP, max 5 MB.
- OCR: tesseract.js, self-hosted (worker, core, English data copied into `web/public/tesseract/` at install/build), loaded only when a guest picks a receipt.
- DP amount = ceil(total × percent / 100), computed by the server.
- `payments.method` gains `maya`.

## Approaches considered
- **OCR in the browser (chosen):** free, private, guest confirms the number. Costs a 4–10 MB one-time download on upload.
- OCR on the server: heavier server, receipt photos processed server-side; no benefit for this size of hotel.
- Typed reference only: rejected; the user asked for automatic reading.
