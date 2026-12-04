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
      { label: "Setup needed", href: "/admin", words: "setup set-up missing test mode" },
    ],
    help: {
      what: "Today at a glance: the day’s bookings, refunds that need attention, and anything still to set up. Nothing here changes the website.",
      where: "Only here, in the admin.",
      when: "Shows the current state. Reload to see the latest.",
      check: "Links in each section open the details, such as the day sheet.",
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
      what: "All appointments: studio rentals, photography and content sessions, and blocked time. Click an appointment to view, reschedule or cancel it, or take a payment. Use “New booking” to book for a client.",
      where: "Booked times disappear from /book for everyone and appear in the client’s account. The client is emailed when you book, reschedule or cancel.",
      when: "Right away.",
      check: "On /book, choose the same studio and day: the time you booked is no longer available.",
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
      what: "All bookings between two dates: date, studio, client, total, card payments and status. Cancel or refund from the list, or open a booking to reschedule, edit or take a payment.",
      where: "Canceled or rescheduled bookings free their time on /book and update in the client’s account (/account). The client is emailed.",
      when: "Right away.",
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
    href: "/admin/loyalty",
    label: "Loyalty",
    group: "Bookings & clients",
    words: "stamps rewards free hour loyalty program punch card",
    sections: [
      { label: "Loyalty overview", href: "/admin/loyalty#loyalty-overview", words: "enrolled issued redeemed unused" },
      { label: "Reward codes", href: "/admin/loyalty?view=codes#loyalty-codes", words: "free hour codes LR" },
      { label: "Loyalty clients", href: "/admin/loyalty?view=clients#loyalty-clients", words: "stamps balance history" },
    ],
    help: {
      what: "The loyalty program in one place: how many clients are in it, every reward code and its status, and each client's stamps and rewards. Search by name, email or code, and filter by status and date.",
      where: "Only here, in the admin. Clients see their own stamps and rewards on their account page (/account).",
      when: "Shows the current state. Stamps and rewards are changed on each client's page, and show here right away.",
      check: "Open a client to see their visits and rewards, then their page to add or remove stamps.",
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
      when: "Right away.",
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
      { label: "Upcoming blocks", href: "/admin/availability#blocks", words: "remove unblock" },
    ],
    help: {
      what: "Times when a studio cannot be booked: a private event, repairs, a day off.",
      where: "Those times are not offered on the booking page (/book), and show as blocked on the calendar.",
      when: "At once. A booking already made in that time stays: move or cancel it on the calendar.",
      check: "Start a booking on /book for that studio and day: the blocked times are not offered.",
    },
  },
  {
    href: "/admin/schedule",
    label: "Staff Schedule",
    group: "Schedule",
    words: "staff shifts work schedule availability unavailable day off time off employees rota",
    sections: [
      { label: "Upcoming shifts", href: "/admin/schedule#shifts", words: "my shifts work" },
      { label: "Unavailable", href: "/admin/schedule#unavailable", words: "day off time off can't work" },
    ],
    help: {
      what: "Who works when. Each staff member marks the days or hours they can’t work. Owners, and attendants or photographers you allow under Staff, see everyone and assign shifts.",
      where: "Only here, in the admin. It is separate from bookings: it never blocks a client’s appointment.",
      when: "At once.",
      check: "Tick a day on the calendar and mark it unavailable: it shows on that day, and in the list below.",
    },
  },
  {
    href: "/admin/equipment-calendar",
    label: "Equipment calendar",
    group: "Schedule",
    words: "equipment reserved day prepare move studios softbox light",
    sections: [
      { label: "Reserved", href: "/admin/equipment-calendar#reserved" },
      { label: "Free all day", href: "/admin/equipment-calendar#free", words: "available" },
    ],
    help: {
      what: "For a day: which equipment and props are reserved, for which studio, appointment and client, from when to when, and what is still free. To get things ready and move shared equipment between studios.",
      where: "Only here, in the admin.",
      when: "As it stands now.",
      check: "Open a day with a booking that reserved equipment: it is listed under Reserved.",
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
    words: "equipment inventory complimentary included premium lighting modifiers softbox light projector repairs maintenance",
    sections: [
      { label: "Add equipment", href: "/admin/equipment#new-equipment", words: "new item light" },
      { label: "Included with every rental", href: "/admin/equipment#category-included" },
      { label: "Complimentary", href: "/admin/equipment#category-complimentary", words: "free" },
      { label: "Premium", href: "/admin/equipment#category-premium", words: "paid price" },
    ],
    help: {
      what: "All your equipment: included with every rental, complimentary (reserved for free) or premium (reserved for a price per appointment), with brand and model, dimensions, picture, how many you have, studio, and days out for repairs.",
      where: "The booking page (/book): “Included with Your Rental”, and “Reserve Additional Equipment”. The Equipment & Add-ons page (/equipment). Each appointment lists what it reserved.",
      when: "Right away. Bookings already made keep the price they were made with.",
      check: "Start a booking on /book: the equipment is listed after the time. Open /equipment in a private window.",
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
      what: "The props clients can reserve with a booking: how many there are, their price, picture and the days they are away. Equipment has its own page.",
      where: "The add-ons step of the booking page (/book), with the picture beside the name. A prop all taken at a time is not offered then.",
      when: "Right away.",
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
      { label: "Sessions offered", href: "/admin/photography#sessions-on-sale", words: "packages price" },
      { label: "Photographer’s working hours", href: "/admin/photography#working-hours", words: "photographer hours" },
      { label: "Photographer’s days off", href: "/admin/photography#blocked-time", words: "vacation blocked" },
      { label: "Photography photos", href: "/admin/photography#photography-photos", words: "gallery portfolio pictures" },
    ],
    help: {
      what: "The photographer’s sessions, working hours, days off and blocked time, and the photos shown for photography.",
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
      { label: "Content sessions offered", href: "/admin/content#sessions-on-sale", words: "packages price" },
      { label: "Content creator’s working hours", href: "/admin/content#working-hours", words: "hours" },
      { label: "Content creator’s days off", href: "/admin/content#blocked-time", words: "vacation blocked" },
    ],
    help: {
      what: "The content creator’s sessions, working hours, days off and blocked time.",
      where: "The content creation booking page (/book/content).",
      when: "Right away.",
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
      what: "The website itself: its pages and their text and pictures, its design (colors, fonts), and its header, menu and footer.",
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
      { label: "Rescheduling and cancellation emails", href: "/admin/emails#rescheduling-and-cancellations", words: "reschedule cancel moving" },
      { label: "Payment emails", href: "/admin/emails#payments", words: "receipt payment link refund" },
      { label: "Codes and sign-in emails", href: "/admin/emails#codes-and-sign-in", words: "sign-in code stamp free hour" },
      { label: "Membership emails", href: "/admin/emails#memberships" },
      { label: "Studio notifications", href: "/admin/emails#studio-notifications", words: "owner alerts notices" },
    ],
    help: {
      what: "The automated emails: confirmations, reminders, receipts, cancellations and more.",
      where: "Client inboxes, and the studio’s for studio notifications. The website itself doesn’t change.",
      when: "Emails sent after you save. Emails already sent don’t change.",
      check: "Open an email to preview it with a sample booking.",
    },
  },
  {
    href: "/admin/staff",
    label: "Staff",
    group: "Team & settings",
    words: "team people manager attendant photographer access roles",
    sections: [
      { label: "Add a staff member", href: "/admin/staff#add-staff", words: "new person invite attendant photographer" },
      { label: "What Studio Attendants can do", href: "/admin/staff", words: "permissions switches access" },
      { label: "What Photographers can do", href: "/admin/staff", words: "permissions switches access" },
    ],
    help: {
      what: "Your team: Studio Attendants and Photographers, and what each level can access. Owners are set in the site’s configuration, not here.",
      where: "Admin only. Staff sign in at /account with their email and see only what their level allows.",
      when: "Right away, on their next page.",
      check: "Ask the person to sign in at /account and check their menu.",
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
