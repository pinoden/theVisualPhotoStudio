/**
 * The admin's pages, in one place: the menu's groups and order, what the menu's search finds, and what each page's
 * "i" explains (the owner, 2026-11-29: "Can we add a search bar to the menu? ... maybe it makes sense to reorganize it
 * with menus and submenus ... add a little "i" button ... it should answer a questions "what, where, when?"";
 * question 111 in ProjectLibrary.md).
 */

/** What a page's "i" says: what changes, where it shows, when, and how to look at it. */
export interface PageHelp {
  what: string;
  where: string;
  when: string;
  check: string;
}

/** A part of a page the search finds: its name, and the anchor or address that leads to it. */
export interface PageSection {
  label: string;
  href: string;
  /** Other words someone may look for it by. */
  words?: string;
}

export interface AdminPage {
  href: string;
  label: string;
  group: string;
  words?: string;
  sections?: PageSection[];
  help: PageHelp;
}

/**
 * The menu's groups, in order: what is used every day first, what is set up once last. A group is a heading over its
 * pages, not a submenu to open: every page stays one press away, and on a phone nothing is folded out of sight.
 */
export const ADMIN_GROUPS = ["Today", "Bookings & clients", "Schedule", "What you offer", "Website, forms & emails", "Team & settings"] as const;

export const ADMIN_PAGES = [
  {
    href: "/admin",
    label: "Overview",
    group: "Today",
    words: "home dashboard today",
    sections: [
      { label: "Refunds", href: "/admin#refunds", words: "refund money back action required processing" },
      { label: "Set-up still needed", href: "/admin", words: "setup missing test mode" },
    ],
    help: {
      what: "The studio today at a glance: the day’s bookings, refunds waiting for you, and anything the site still needs to work for real. Nothing here changes the website.",
      where: "Only here, in the admin.",
      when: "Always as things stand now: reload the page to see the latest.",
      check: "The links in the cards open what they count, such as the day sheet.",
    },
  },
  {
    href: "/admin/calendar",
    label: "Calendar",
    group: "Today",
    words: "appointments schedule week day month agenda",
    sections: [
      { label: "New booking", href: "/admin/calendar/new", words: "book for a client add appointment" },
      { label: "Week, Mon-Thu, Fri-Sun", href: "/admin/calendar?view=week", words: "days grid" },
      { label: "Month", href: "/admin/calendar?view=month" },
      { label: "Agenda", href: "/admin/calendar?view=agenda", words: "list" },
    ],
    help: {
      what: "Every appointment: studio rentals, photography and content creation sessions, and blocked time. Press an appointment to see it, move it, cancel it or take a payment. “New booking” books for a client.",
      where: "A booking you make or move here takes that time off the booking page (/book) for everyone, and is on the client’s account page. The client is emailed when you book, move or cancel for them.",
      when: "At once.",
      check: "Open the booking page (/book), choose the same studio and day: the time you booked is no longer offered.",
    },
  },
  {
    href: "/staff",
    label: "Day sheet",
    group: "Today",
    words: "today staff list arrivals",
    help: {
      what: "The day’s bookings as a list for whoever is at the studio: who comes when, to which studio, with what add-ons and notes.",
      where: "Only here, in the admin. A Studio Attendant sees the days assigned to them, unless the owners let them see every day.",
      when: "As things stand now: reload the page to see the latest.",
      check: "Choose another day at the top to see its sheet.",
    },
  },
  {
    href: "/admin/bookings",
    label: "Bookings",
    group: "Bookings & clients",
    words: "orders payments refunds list export",
    help: {
      what: "Every booking between two dates as a list: when, studio, client, total, what was paid by card, and status. A booking can be cancelled from the list; open one to move it, change it, take a payment or refund it.",
      where: "A cancelled or moved booking frees its time on the booking page (/book), and shows on the client’s account page (/account). The client is emailed about it.",
      when: "At once.",
      check: "Open the booking: its History lists every change, with when and by whom.",
    },
  },
  {
    href: "/admin/waitlist",
    label: "Waitlist",
    group: "Bookings & clients",
    words: "waiting list full day",
    help: {
      what: "The clients waiting for a time on a day that was full.",
      where: "Clients join it on the booking page (/book) for a day that is full. When a cancellation or a move frees a time that fits, the site emails them; nothing is booked for them.",
      when: "The email goes as soon as the time is freed.",
      check: "On /book, choose a day that is full: it offers “Join the waitlist”.",
    },
  },
  {
    href: "/admin/customers",
    label: "Customers",
    group: "Bookings & clients",
    words: "clients people contacts email phone",
    sections: [
      { label: "Find a customer", href: "/admin/customers#customer-search", words: "search client" },
    ],
    help: {
      what: "Everyone who has booked, by email address. Open one for their contact details, appointments, codes and credit, loyalty stamps and rewards, and payments and receipts.",
      where: "Only here, in the admin. A client sees their own bookings, codes, stamps and receipts on their account page (/account).",
      when: "Always as things stand now.",
      check: "Search for the client by name or email at the top of this page.",
    },
  },
  {
    href: "/admin/memberships",
    label: "Memberships",
    group: "Bookings & clients",
    words: "plans members monthly subscription hours",
    sections: [
      { label: "Plans", href: "/admin/memberships#plans", words: "price hours monthly" },
      { label: "Members", href: "/admin/memberships#members", words: "subscribers" },
    ],
    help: {
      what: "The membership plans (their price, hours and studios) and the people who hold one.",
      where: "Plans are on the Memberships page (/memberships), where clients buy them. A member’s hours pay for bookings on the booking page.",
      when: "At once.",
      check: "Open /memberships in a private window: it shows the plans as clients see them.",
    },
  },
  {
    href: "/admin/codes",
    label: "Codes",
    group: "Bookings & clients",
    words: "discount promo coupon gift credit voucher balance",
    sections: [
      { label: "Create a code", href: "/admin/codes#create-code", words: "discount promo coupon new credit free hour" },
      { label: "Check a code’s balance", href: "/admin/codes#code-check", words: "credit left" },
      { label: "Return a pet fee as studio credit", href: "/admin/codes#pet-fee-credit", words: "dog animal" },
    ],
    help: {
      what: "Discount codes, studio credit and free hours, made by you or by the site (a late cancellation’s credit, a loyalty free hour).",
      where: "Clients type a code at the payment step of the booking page (/book). “Check Code Balance” above the booking steps shows what a code has left.",
      when: "A code works as soon as it is saved, on the days you allow it.",
      check: "Book on /book and type the code at the payment step: the discount shows in the total before anything is paid.",
    },
  },
  {
    href: "/admin/availability",
    label: "Availability & Blocked Time",
    group: "Schedule",
    words: "block close unavailable holiday off",
    sections: [
      { label: "Block time", href: "/admin/availability#block-form", words: "close studio day off private event repairs" },
      { label: "Blocked from now on", href: "/admin/availability#blocks", words: "remove unblock" },
    ],
    help: {
      what: "Times when a studio cannot be booked: a private event, repairs, a day off.",
      where: "Those times are not offered on the booking page (/book), and show as blocked on the calendar.",
      when: "At once. A booking already made in that time stays: move or cancel it on the calendar.",
      check: "Start a booking on /book for that studio and day: the blocked times are not offered.",
    },
  },
  {
    href: "/admin/hours",
    label: "Opening hours",
    group: "Schedule",
    words: "opening hours open close times",
    help: {
      what: "When each studio is open, day by day.",
      where: "The times offered on the booking page (/book), and the opening hours a website page shows in its address box.",
      when: "At once, for bookings made from then on. Bookings already made are not moved.",
      check: "Start a booking on /book and choose a day: the first and last times follow the hours.",
    },
  },
  {
    href: "/admin/addons",
    label: "Add-ons",
    group: "What you offer",
    words: "addons extras pet fee guests props",
    help: {
      what: "The add-ons clients can choose while booking (extra guests, a pet, props), with their prices, the studios they come with and whether they are offered. Props in a limited number also have Props & Resources.",
      where: "The add-ons step of the booking page (/book), and the Guest Information page’s answers about groups and pets.",
      when: "At once, for bookings made from then on. Bookings already made keep the name and price they were made with.",
      check: "Start a booking on /book for a studio: the add-ons are listed after the time.",
    },
  },
  {
    href: "/admin/equipment",
    label: "Equipment",
    group: "What you offer",
    words: "equipment complimentary included lighting modifiers backdrops",
    help: {
      what: "What comes with every studio rental at no charge, each with a picture and a description, in your order.",
      where: "“Complimentary Equipment” on the Equipment & Add-ons page (/equipment, under Info in the menu). The paid add-ons below it come from Add-ons.",
      when: "At once.",
      check: "Open /equipment in a private window.",
    },
  },
  {
    href: "/admin/studios",
    label: "Studios",
    group: "What you offer",
    words: "studio blanche dayglow paris photos floor plan facts",
    sections: [
      { label: "Studios taken off the site", href: "/admin/studios#studios-off", words: "hidden put back" },
      { label: "Studio photos and floor plan", href: "/admin/studios", words: "pictures gallery" },
    ],
    help: {
      what: "Each studio’s name, description, facts, guests, photos and floor plan, each in a part that opens when its name is pressed. The add-ons are on a page of their own.",
      where: "The Our Studios page (/studios), each studio’s part of it, the Rates page and the booking page (/book).",
      when: "At once. A photo shows once it is chosen as the studio’s photo here; adding it to the picture library alone does not show it anywhere.",
      check: "Open /studios, or start a booking on /book and choose the studio.",
    },
  },
  {
    href: "/admin/prices",
    label: "Prices",
    group: "What you offer",
    words: "rates cost price weekday weekend bundle tax",
    sections: [
      { label: "How prices work", href: "/admin/prices#how-prices-work", words: "half hour whole hour duration lengths more" },
      { label: "Sales", href: "/admin/prices#sales", words: "discount black friday percent" },
      { label: "Add a sale", href: "/admin/prices#sale-form", words: "new discount" },
      { label: "Sales tax", href: "/admin/prices#sales-tax-card", words: "tax" },
      { label: "Holidays", href: "/admin/prices#holidays", words: "christmas thanksgiving" },
      { label: "Holidays and special dates", href: "/admin/prices#special-dates", words: "weekend price date" },
    ],
    help: {
      what: "What studio time costs: by studio, length and weekday or weekend, studios booked together, sales, holidays and sales tax.",
      where: "The Rates page (/rates), the studios’ pages and the booking page (/book), where the total is worked out.",
      when: "At once, for bookings made from then on. A booking already made keeps the price it was made at.",
      check: "Open /rates, or start a booking on /book: the price beside each length is the new one.",
    },
  },
  {
    href: "/admin/props",
    label: "Props & Resources",
    group: "What you offer",
    words: "props equipment stock items wings",
    sections: [
      { label: "Add a prop", href: "/admin/props#new-prop", words: "new item" },
    ],
    help: {
      what: "The props and equipment clients can reserve with a booking: how many there are, their price, picture and the days they are away.",
      where: "The add-ons step of the booking page (/book), with the picture beside the name. A prop all taken at a time is not offered then.",
      when: "At once.",
      check: "Start a booking on /book for a studio the prop belongs to: it is listed among the add-ons.",
    },
  },
  {
    href: "/admin/setups",
    label: "Seasonal setups",
    group: "What you offer",
    words: "styled setups decor christmas holiday season",
    sections: [
      { label: "Add a setup", href: "/admin/setups#new-setup", words: "new decor" },
    ],
    help: {
      what: "The styled decor setups: their studio, days, description, highlights and pictures.",
      where: "The Styled Setups page (/styled-setups), in the website’s menu under Info and in the footer; and a note on the booking page for a client who books that studio on one of its days.",
      when: "At once. A setup shows as current, upcoming or past by its days.",
      check: "Open /styled-setups.",
    },
  },
  {
    href: "/admin/photography",
    label: "Photography",
    group: "What you offer",
    words: "photographer sessions packages photos portfolio",
    sections: [
      { label: "Sessions on sale", href: "/admin/photography#sessions-on-sale", words: "packages price" },
      { label: "Photographer’s working hours", href: "/admin/photography#working-hours", words: "photographer hours" },
      { label: "Photographer’s days off", href: "/admin/photography#blocked-time", words: "vacation blocked" },
      { label: "Photography photos", href: "/admin/photography#photography-photos", words: "gallery portfolio pictures" },
    ],
    help: {
      what: "The photographer’s sessions on sale, working hours, days off and blocked time, and the photos shown for photography.",
      where: "Sessions and times: the photography booking page (/book/photography). Photos: wherever a website page has a Gallery set to “the photos chosen under Admin → Photography” (the Photography page, /services, has one).",
      when: "At once. A photo added to the picture library alone shows nowhere: it must be added under Photos here.",
      check: "Open /book/photography for the times, and /services for the photos.",
    },
  },
  {
    href: "/admin/content",
    label: "Content Creation",
    group: "What you offer",
    words: "content creator reels videos social sessions",
    sections: [
      { label: "Content sessions on sale", href: "/admin/content#sessions-on-sale", words: "packages price" },
      { label: "Content creator’s working hours", href: "/admin/content#working-hours", words: "hours" },
      { label: "Content creator’s days off", href: "/admin/content#blocked-time", words: "vacation blocked" },
    ],
    help: {
      what: "The content creator’s sessions on sale, working hours, days off and blocked time.",
      where: "The content creation booking page (/book/content).",
      when: "At once.",
      check: "Open /book/content and choose a day.",
    },
  },
  {
    href: "/admin/website",
    label: "Website",
    group: "Website, forms & emails",
    words: "site pages design editor",
    sections: [
      { label: "Pages", href: "/admin/website/pages", words: "edit page text home faq policies" },
      { label: "Design", href: "/admin/website/design", words: "colours colors fonts look" },
      { label: "Header, menu & footer", href: "/admin/website/navigation", words: "navigation links logo announcement social" },
      { label: "Pictures", href: "/admin/website/media", words: "photos images media library upload videos" },
      { label: "Collections", href: "/admin/website/media/collections", words: "picture sets seasonal gallery" },
      { label: "Your fonts", href: "/admin/website/fonts", words: "typeface upload" },
    ],
    help: {
      what: "The website itself: its pages and their text and pictures, its design (colours, fonts), and its header, menu and footer.",
      where: "Every public page of the website.",
      when: "Pages, the design and the header, menu and footer: not until you press Publish; until then your change is a draft that only the admin sees in the preview. Pictures and collections: at once, but a picture shows only where something uses it: a page’s block (published), a collection a gallery shows, or a studio’s, prop’s, setup’s or photography photo.",
      check: "Press “Preview” to see the draft. After Publish, open the page in a private window (or reload it) to see what visitors see.",
    },
  },
  {
    href: "/admin/forms",
    label: "Booking Forms & Agreements",
    group: "Website, forms & emails",
    words: "questions waiver policies intake agreement contract",
    sections: [
      { label: "Studio policies", href: "/admin/forms", words: "rules accept" },
      { label: "Intake questions", href: "/admin/forms#questions", words: "form ask initials" },
      { label: "Agreements and waivers", href: "/admin/forms#agreements", words: "contract sign waiver" },
      { label: "Preview the booking form", href: "/admin/forms#preview", words: "test" },
    ],
    help: {
      what: "The questions clients answer and the agreements and policies they accept when they book.",
      where: "The policies step at the end of the booking page (/book), before payment. What a client agreed to is on their booking and in their account.",
      when: "Only once published: a new question or a changed agreement is a draft until you press Publish. Bookings already made keep what they agreed to.",
      check: "Use “Preview the booking form” at the bottom of this page, then make a booking on /book.",
    },
  },
  {
    href: "/admin/emails",
    label: "Emails",
    group: "Website, forms & emails",
    words: "email wording message confirmation reminder template",
    sections: [
      { label: "Booking emails", href: "/admin/emails#bookings", words: "confirmation reminder review" },
      { label: "Moving and cancelling emails", href: "/admin/emails#moving-and-cancelling", words: "reschedule cancel" },
      { label: "Payment emails", href: "/admin/emails#payments", words: "receipt payment link refund" },
      { label: "Codes and signing in emails", href: "/admin/emails#codes-and-signing-in", words: "sign-in code stamp free hour" },
      { label: "Membership emails", href: "/admin/emails#memberships" },
      { label: "Notices to the studio", href: "/admin/emails#notices-to-the-studio", words: "owner alerts" },
    ],
    help: {
      what: "The wording of the emails the site sends by itself: confirmations, reminders, receipts, cancellations and the rest.",
      where: "In clients’ inboxes (and the studio’s, for the emails sent to it). Nothing on the website changes.",
      when: "For the emails sent after you save. Emails already sent are not changed.",
      check: "Open an email here to read it as it will be sent, with a sample booking filled in.",
    },
  },
  {
    href: "/admin/staff",
    label: "Staff",
    group: "Team & settings",
    words: "team people manager attendant photographer access roles",
    sections: [
      { label: "Add a staff member", href: "/admin/staff#add-staff", words: "new person invite manager attendant" },
      { label: "What Studio Managers can do", href: "/admin/staff", words: "permissions switches" },
      { label: "What Studio Attendants can do", href: "/admin/staff", words: "permissions switches" },
    ],
    help: {
      what: "The studio’s team: Studio Managers and Studio Attendants, the days each attendant is assigned, and the switches for what each level may do. Owners are set in the site’s configuration, not here.",
      where: "Only in the admin. A staff member signs in at /account with their email and sees only what their level allows.",
      when: "At once, from their next page.",
      check: "Ask the person to sign in at /account and look at their menu.",
    },
  },
  {
    href: "/admin/settings",
    label: "Settings",
    group: "Team & settings",
    words: "rules notice cancel reschedule loyalty records switches",
    sections: [
      { label: "Booking rules", href: "/admin/settings#booking", words: "notice advance minimum horizon start times reminder guests" },
      { label: "Cancellations and rescheduling", href: "/admin/settings#cancellations-and-rescheduling", words: "cancel cancelling refund credit late fee" },
      { label: "Loyalty program", href: "/admin/settings#loyalty-program", words: "free hour stamps regular" },
      { label: "Membership rules", href: "/admin/settings#memberships", words: "weekend hours back" },
      { label: "Records", href: "/admin/settings#records", words: "delete keep years privacy" },
      { label: "Getting in", href: "/admin/settings#getting-in", words: "door code directions arrival building" },
      { label: "Contact form messages", href: "/admin/settings#contact-inbox", words: "contact inbox email" },
    ],
    help: {
      what: "The studio’s rules: booking notice, cancellations and rescheduling, loyalty, memberships, records, building access, the Book page message, and where contact form messages go.",
      where: "The booking pages and their policies step, client accounts, and emails. The FAQ and Policies pages show some of these figures.",
      when: "Right away, for new bookings. Existing bookings keep the rules they were made under.",
      check: "Start a booking on /book: the policies step shows the current rules.",
    },
  },
] as const satisfies readonly AdminPage[];


/** The anchor of a section named by its heading: "Cancellations and rescheduling" is "cancellations-and-rescheduling". */
export const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/:.*$/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** The page whose "i" a page shows: itself, or the menu's page it belongs to. */
export const pageOf = (href: string): AdminPage | undefined => ADMIN_PAGES.find((page) => page.href === href);
