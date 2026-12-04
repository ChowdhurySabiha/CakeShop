/* Crumbwise: built-in customer message templates.
   {tokens} are filled in from the order and the baker's details. Anything
   still in [square brackets] is for the baker to fill in before sending.
   status: the order status (0-5) the template is meant for, or null for any time. */
window.CRUMBWISE_TEMPLATES = [
  // ------------------------------------------------------------- English, by order stage
  {
    id: "en-hello", lang: "en", status: 0, title: "New enquiry reply", shortcut: "/hello",
    body: `Hi {name}! Thank you for getting in touch with {bakery} 🎂

I'd love to make your cake. So I can give you an exact price, please fill in this short order form (it takes about 2 minutes):
{formLink}

If you have a design photo, send it here too. I'll reply with your price within [24 hours].

Please note: I need at least {noticeDays} days' notice, and dates are booked once the advance is paid.`,
  },
  {
    id: "en-hello-details", lang: "en", status: 0, title: "Thanks for the details", shortcut: "/got-it",
    body: `Hi {name}! Thank you for the details 😊 Let me work out the price for your {cake} and I'll get back to you by [time today / tomorrow].`,
  },
  {
    id: "en-quote", lang: "en", status: 1, title: "Quote", shortcut: "/quote",
    body: `Hi {name}! Here's the price for your cake 🎂

{cake}
For: {date}, {place}
Price: {total}

To book your date, please send an advance of {advance} by bKash:
Number: {bkash}
Method: {bkashMethod}
Reference: {name} or order #{orderNo}

Then reply here with the Transaction ID (TrxID). The balance of {balanceAfterAdvance} is due on [pickup / delivery].

I hold dates for [24 hours] without an advance, so do let me know if you'd like to go ahead!`,
  },
  {
    id: "en-booked", lang: "en", status: 2, title: "Booking confirmation", shortcut: "/booked",
    body: `Thank you, {name}! I've received your advance of {paid} (TrxID [TrxID]) ✅

Your order is confirmed:
🎂 {cake}
✍️ Message on the cake: "{message}"
📅 {date}, {time}
📍 {place}
💰 Balance due on the day: {balance}

Please check these details, especially the date and the spelling of the message, and tell me today if anything needs changing.

Changes to the design are fine until [2 days] before. I'll message you the day before as a reminder.`,
  },
  {
    id: "en-remind", lang: "en", status: 3, title: "Reminder (1–2 days before)", shortcut: "/remind",
    body: `Hi {name}! Just a quick reminder that your cake will be ready on {date} 🎂

[For pickup: You can collect it from [address] between [time] and [time].]
[For delivery: It will reach you at [address] between [time] and [time]. Is someone available to receive it at that time?]

The balance is {balance}, payable by bKash ({bkash}) or cash.

See you soon!`,
  },
  {
    id: "en-ready", lang: "en", status: 4, title: "Ready for pickup", shortcut: "/ready",
    body: `Your cake is ready, {name}! 🎉

You can collect it from [address] any time between [time] and [time]. Balance due: {balance}.

Cake care: keep it in the fridge until about [30 minutes] before serving, and carry the box flat on the floor of the car or on your lap, not on a seat.`,
  },
  {
    id: "en-onway", lang: "en", status: 4, title: "Out for delivery", shortcut: "/onway",
    body: `Your cake is on its way, {name}! 🚚

It should reach you by around [time]. The rider's number is [number].
Balance due on delivery: {balance} (bKash {bkash} or cash).

Cake care: please put it in the fridge as soon as it arrives and take it out about [30 minutes] before serving.`,
  },
  {
    id: "en-thanks", lang: "en", status: 5, title: "Thank you and review", shortcut: "/thanks",
    body: `Hi {name}! I hope the celebration was wonderful and everyone enjoyed the cake 😊

Thank you so much for ordering from {bakery}. If you have a minute, a short review would mean a lot to a small home bakery like mine:
{reviewLink}

And if you took any photos of the cake, I'd love to see them!`,
  },
  // ------------------------------------------------------------- English, trickier moments
  {
    id: "en-followup", lang: "en", status: 1, title: "No reply to your quote", shortcut: "/followup",
    body: `Hi {name}! Just checking whether you'd like to go ahead with your cake for {date}. I have a few other requests for that date, so I can hold it for you until [time tomorrow]. No pressure at all if your plans have changed!`,
  },
  {
    id: "en-booked-out", lang: "en", status: null, title: "Fully booked", shortcut: "/booked-out",
    body: `Hi {name}, thank you so much for thinking of {bakery}! I'm sorry, but I'm fully booked on {date} and won't be able to give your cake the care it deserves. I do have space on [other date], if that works for you. I hope to bake for you another time 💕`,
  },
  {
    id: "en-change", lang: "en", status: null, title: "Change request after confirming", shortcut: "/change",
    body: `Thanks for letting me know, {name}! I can change [the flavour / the design] to [new choice]. [This doesn't change the price. / This brings the price to ৳[new total], so the balance becomes ৳[new balance].] Please reply "OK" to confirm and I'll update your order.`,
  },
  {
    id: "en-too-late", lang: "en", status: null, title: "Too late for a change", shortcut: "/too-late",
    body: `I'm sorry, {name}, I've already [baked the layers / started decorating], so I can't change [this] now. I can still [change the message / add a topper] if you'd like.`,
  },
  {
    id: "en-balance", lang: "en", status: 5, title: "Balance still unpaid", shortcut: "/balance",
    body: `Hi {name}! I hope you enjoyed the cake 🎂 Just a gentle reminder that the balance of {balance} is still due. You can send it by bKash to {bkash} with the reference {name}. Thank you!`,
  },
  {
    id: "en-cancel", lang: "en", status: null, title: "Customer cancels", shortcut: "/cancel",
    body: `I'm sorry to hear that, {name}. As mentioned when you booked, [your cancellation rule]. [I'll send ৳[amount] back to your bKash number today. / The advance covers the ingredients I've already bought.] I hope I can bake for you another time.`,
  },
  {
    id: "en-late", lang: "en", status: null, title: "You're running late", shortcut: "/late",
    body: `Hi {name}, I'm so sorry, but your cake will arrive about [30 minutes] later than planned, at around [time], because [the rider is delayed / of heavy traffic]. It's ready and looking lovely. Thank you for your patience!`,
  },
  // ------------------------------------------------------------- বাংলা
  {
    id: "bn-hello", lang: "bn", status: 0, title: "নতুন ইনকোয়ারি", shortcut: "/hello-bn",
    body: `হ্যালো {name}! {bakery}-এ যোগাযোগ করার জন্য ধন্যবাদ 🎂

সঠিক দাম জানাতে, অনুগ্রহ করে এই ছোট অর্ডার ফর্মটি পূরণ করুন (মাত্র ২ মিনিট লাগবে):
{formLink}

ডিজাইনের কোনো ছবি থাকলে এখানে পাঠিয়ে দিন। [২৪ ঘণ্টার] মধ্যে দাম জানিয়ে দেব।

অনুগ্রহ করে অন্তত {noticeDays} দিন আগে অর্ডার করুন। অ্যাডভান্স পাওয়ার পর তারিখ বুক করা হয়।`,
  },
  {
    id: "bn-quote", lang: "bn", status: 1, title: "দাম জানানো", shortcut: "/quote-bn",
    body: `হ্যালো {name}! আপনার কেকের দাম জানাচ্ছি 🎂

{cake}
তারিখ: {date}, {place}
দাম: {total}

তারিখটি বুক করতে বিকাশে {advance} অ্যাডভান্স পাঠান:
নম্বর: {bkash}
পদ্ধতি: {bkashMethod}
রেফারেন্স: {name} বা অর্ডার #{orderNo}

তারপর এখানে ট্রানজেকশন আইডি (TrxID) পাঠিয়ে দিন। বাকি {balanceAfterAdvance} [পিকআপ / ডেলিভারির] সময় দিতে হবে।

অ্যাডভান্স ছাড়া আমি [২৪ ঘণ্টা] পর্যন্ত তারিখটি ধরে রাখতে পারি।`,
  },
  {
    id: "bn-booked", lang: "bn", status: 2, title: "অর্ডার কনফার্ম", shortcut: "/booked-bn",
    body: `ধন্যবাদ, {name}! আপনার {paid} অ্যাডভান্স পেয়েছি (TrxID [TrxID]) ✅

আপনার অর্ডার কনফার্ম হয়েছে:
🎂 {cake}
✍️ কেকের উপর লেখা: "{message}"
📅 {date}, {time}
📍 {place}
💰 সেদিন বাকি দিতে হবে: {balance}

অনুগ্রহ করে সব তথ্য, বিশেষ করে তারিখ আর লেখার বানান, মিলিয়ে দেখুন। কিছু বদলাতে হলে আজই জানান।`,
  },
  {
    id: "bn-remind", lang: "bn", status: 3, title: "রিমাইন্ডার", shortcut: "/remind-bn",
    body: `হ্যালো {name}! মনে করিয়ে দিচ্ছি, আপনার কেক {date} তৈরি থাকবে 🎂

[পিকআপ: [ঠিকানা] থেকে [সময়] থেকে [সময়]-এর মধ্যে নিতে পারবেন।]
[ডেলিভারি: [সময়] থেকে [সময়]-এর মধ্যে [ঠিকানা]-য় পৌঁছে যাবে। ওই সময় কেউ রিসিভ করার জন্য থাকবেন তো?]

বাকি {balance}, বিকাশে ({bkash}) বা ক্যাশে দিতে পারবেন।`,
  },
  {
    id: "bn-ready", lang: "bn", status: 4, title: "কেক তৈরি / রওনা দিয়েছে", shortcut: "/ready-bn",
    body: `আপনার কেক তৈরি, {name}! 🎉

[পিকআপ: [ঠিকানা] থেকে [সময়]-এর মধ্যে নিয়ে যেতে পারবেন।]
[ডেলিভারি: কেক রওনা দিয়েছে, আনুমানিক [সময়]-এর মধ্যে পৌঁছাবে। রাইডারের নম্বর: [নম্বর]।]
বাকি: {balance}।

খাওয়ার আগ পর্যন্ত কেকটি ফ্রিজে রাখুন, আর পরিবেশনের প্রায় [৩০ মিনিট] আগে বের করুন।`,
  },
  {
    id: "bn-thanks", lang: "bn", status: 5, title: "ধন্যবাদ", shortcut: "/thanks-bn",
    body: `হ্যালো {name}! আশা করি অনুষ্ঠান খুব সুন্দর কেটেছে আর সবার কেকটা ভালো লেগেছে 😊

{bakery} থেকে অর্ডার করার জন্য অনেক ধন্যবাদ। সময় পেলে একটা ছোট রিভিউ দিলে খুব উপকার হবে:
{reviewLink}

কেকের কোনো ছবি তুললে আমাকেও পাঠাবেন, দেখতে খুব ভালো লাগবে!`,
  },
];

/* What each {token} means, and what's shown when the order doesn't have it yet. */
window.CRUMBWISE_TOKENS = [
  { token: "name", label: "Customer's name", en: "[Name]", bn: "[নাম]" },
  { token: "bakery", label: "Your bakery name", en: "[Bakery name]", bn: "[বেকারির নাম]" },
  { token: "cake", label: "Cake (from the order)", en: "[Size] [flavour] cake, [design]", bn: "[সাইজ] [ফ্লেভার] কেক, [ডিজাইন]" },
  { token: "date", label: "Delivery date", en: "[Day, Date]", bn: "[দিন, তারিখ]" },
  { token: "time", label: "Delivery time", en: "[time]", bn: "[সময়]" },
  { token: "place", label: "Pickup or delivery (from the order form)", en: "[pickup / delivery to area]", bn: "[পিকআপ / ডেলিভারি: এলাকা]" },
  { token: "message", label: "Message on the cake", en: "[Message]", bn: "[লেখা]" },
  { token: "total", label: "Order total", en: "৳[Total]", bn: "৳[মোট]" },
  { token: "advance", label: "Advance to ask for (your % of the total)", en: "৳[Advance]", bn: "৳[অ্যাডভান্স]" },
  { token: "balanceAfterAdvance", label: "Balance after that advance", en: "৳[Balance]", bn: "৳[বাকি]" },
  { token: "paid", label: "Advance already paid", en: "৳[Advance]", bn: "৳[অ্যাডভান্স]" },
  { token: "balance", label: "Balance still to pay", en: "৳[Balance]", bn: "৳[বাকি]" },
  { token: "orderNo", label: "Order number", en: "[Order number]", bn: "[অর্ডার নম্বর]" },
  { token: "formLink", label: "Your order form link", en: "[Order form link]", bn: "[অর্ডার ফর্মের লিংক]" },
  { token: "noticeDays", label: "Days of notice you need", en: "[3]", bn: "[৩]" },
  { token: "bkash", label: "Your bKash number", en: "[Your bKash number]", bn: "[আপনার বিকাশ নম্বর]" },
  { token: "bkashMethod", label: "bKash method", en: "[Send Money / Payment]", bn: "[সেন্ড মানি / পেমেন্ট]" },
  { token: "reviewLink", label: "Your review link", en: "[Review link]", bn: "[রিভিউ লিংক]" },
];
