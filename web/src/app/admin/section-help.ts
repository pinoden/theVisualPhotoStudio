import type { PageHelp } from "./admin-pages";

/**
 * What the "i" of each section of an admin page says (the owner, 2026-11-29: "I want "i" button a little smaller and for
 * each section individually, so if a page has multiple sections each should have a reasonable explanation"; question
 * 111 in ProjectLibrary.md). A section is a card with a heading; it is found by the page's address and the heading's
 * words, or a pattern of them. "*" is any other card of that page with a heading: one studio, one prop, one setup among
 * many. A card found by none has no "i": the page's own "i" at its top explains it.
 */
export interface SectionHelp {
  match: string | RegExp;
  /** The section's name in its "i", for a heading that changes (a booking's day and status): its heading otherwise. */
  title?: string;
  help: PageHelp;
}

const AT_ONCE = "Right away.";
const NEW_BOOKINGS = "At once, for bookings made from then on. Bookings already made keep what they were made with.";

export const SECTION_HELP: Record<string, SectionHelp[]> = {
  "/admin": [
    {
      match: "Setup needed",
      help: {
        what: "What still needs setting up before the site is fully live, such as test-mode payments or unsent emails. Nothing to change here.",
        where: "Only here. Clients notice the effects: no real charges in test mode, no emails without an email service.",
        when: "This box disappears once everything is set up.",
        check: "Reload this page after setup: the line is gone.",
      },
    },
    {
      match: /^Refunds/,
      help: {
        what: "Refunds the site couldn’t make automatically, or that need to be done by hand (like a booking paid in the studio and canceled in time).",
        where: "Only here, and in the email the studio received about each one.",
        when: "Each stays here until it’s handled.",
        check: "Open the booking: its payment summary shows the refund once it’s done.",
      },
    },
    {
      match: "Test mode",
      help: {
        what: "Whether card payments are real or in test mode.",
        where: "The payment step of every booking page.",
        when: "Changes only when the payment keys on the host change.",
        check: "In test mode no real card is charged.",
      },
    },
  ],
  "/admin/calendar/new": [
    {
      match: "1. What and when",
      help: {
        what: "The studio, day and length of a booking you make for a client. “Show free times” lists the times free for it.",
        where: "Nothing changes yet: this only looks.",
        when: "Nothing is booked until “Book for the client” in the next step.",
        check: "The free times are those the booking page would offer a client, unless “Any time” is ticked.",
      },
    },
    {
      match: "2. Time and client",
      help: {
        what: "The start time and the client’s name, email, phone and notes. The price shown is paid at the studio: nothing is charged online. “Book for the client” makes the booking.",
        where: "The calendar, the client’s account page (/account), and the booking page, where the time is no longer offered. The client is emailed a confirmation.",
        when: AT_ONCE,
        check: "The appointment opens after booking; it is on the calendar on its day.",
      },
    },
  ],
  "/admin/codes": [
    {
      match: "Check a code’s balance",
      help: {
        what: "The remaining balance of any code: studio credit, reschedule code, free hour, discount or membership hours. Checking doesn’t use it.",
        where: "Only here. Clients can check their own with “Check Code Balance” on /book.",
        when: "Current balance.",
        check: "Enter the code and click “Check balance”.",
      },
    },
    {
      match: "Create a code",
      help: {
        what: "A new discount code (percent off a rental or session), dollar credit, or free hour, with its expiry, number of uses, who can use it and on which days.",
        where: "Clients enter it at checkout on /book. A code limited to one email works only for that client.",
        when: "Right away, until it expires.",
        check: "Start a booking on /book and enter the code at checkout: the total goes down before payment.",
      },
    },
    {
      match: "Return a pet fee as studio credit",
      help: {
        what: "Returns a booking’s pet fee as studio credit when the pet didn’t come.",
        where: "The client is emailed a credit code they can use on /book.",
        when: AT_ONCE,
        check: "Check the new code’s balance above.",
      },
    },
  ],
  "/admin/memberships": [
    {
      match: "Members",
      help: {
        what: "The clients who hold a membership, and where each one stands.",
        where: "Each member sees theirs on their account page (/account/membership).",
        when: "As it stands now.",
        check: "A member’s own page shows their hours and payments.",
      },
    },
    {
      match: "Plans",
      help: {
        what: "The plans clients can buy: hours a month, price a month, studios, description. A plan can be stopped.",
        where: "The Memberships page (/memberships), where clients buy them. Members’ hours pay for bookings on /book.",
        when: "At once. A new price or number of hours is for members who join afterwards; a stopped plan stays with those who have it.",
        check: "Open /memberships in a private window.",
      },
    },
  ],
  "/admin/addons": [
    {
      match: "Add-ons",
      help: {
        what: "The extras a client can add while booking: extra guests, a pet, something else, with their price and the studios they are offered with.",
        where: "The add-ons step of the booking page (/book). “What it is for” also answers the Guest Information page’s questions about groups and pets.",
        when: NEW_BOOKINGS,
        check: "Start a booking on /book for a studio: the add-ons are listed after the time.",
      },
    },
    {
      match: "Add an add-on",
      help: {
        what: "A new extra to offer with bookings.",
        where: "The add-ons step of the booking page (/book).",
        when: AT_ONCE,
        check: "Start a booking on /book: it is listed among the add-ons.",
      },
    },
  ],
  "/admin/studios": [
    {
      match: "Taken off the site",
      help: {
        what: "Studios no longer shown or booked. Their bookings are kept, and a studio can be put back on the site.",
        where: "A studio taken off is not on /studios, /rates or the booking page.",
        when: AT_ONCE,
        check: "Open /studios: only the studios on the site are there.",
      },
    },
    {
      match: "*",
      help: {
        what: "This studio: its name and description, what photographers choose by (size, ceiling, light, what comes with it), its sections, its photos and floor plan, and taking it off the site.",
        where: "The Our Studios page (/studios) and the booking page (/book). Its photos show once they are added here, in this card: a picture in the library alone shows nowhere.",
        when: AT_ONCE,
        check: "Open /studios and find this studio’s part.",
      },
    },
  ],
  "/admin/prices": [
    {
      match: "How prices work",
      help: {
        what: "Rules for lengths not listed below: whether clients can book them (in half hours, whole hours, or listed lengths only), the longest booking, and which lengths show before “More”.",
        where: "The lengths offered on the booking page (/book) and the prices on /rates.",
        when: NEW_BOOKINGS,
        check: "Start a booking on /book and look at the length buttons and “More”.",
      },
    },
    {
      match: "Sales",
      help: {
        what: "Your sales, newest first, with what clients see and whether each is active. You can edit, end or delete a sale.",
        where: "During a sale, /rates, the studio pages and /book show the regular price crossed out next to the sale price.",
        when: "Sales start and end automatically at midnight. Bookings keep the price they were made at.",
        check: "Open /rates on a day the sale is active.",
      },
    },
    {
      match: /^(Add a sale|Change )/,
      help: {
        what: "A sale: name, percent off, studios, which days (weekdays, weekends, holidays), when it can be booked, optionally which dates it applies to, and whether discount codes can be combined.",
        where: "/rates, the studio pages and /book, with the regular price crossed out.",
        when: "From midnight on the “Booked from” date until the end of the “Booked until” date.",
        check: "Open /rates on a sale day, or start a booking on /book to see the price.",
      },
    },
    {
      match: "Sales tax",
      help: {
        what: "The sales tax rate and what it applies to.",
        where: "A separate line at checkout, on the booking and on the receipt. Website prices are shown before tax.",
        when: NEW_BOOKINGS,
        check: "Start a booking on /book: the total shows a tax line.",
      },
    },
    {
      match: "Multi-studio discount",
      help: {
        what: "A discount for studios booked together that don’t have bundle prices.",
        where: "The total on /book for those bookings.",
        when: "Not used while every bundle has its own prices (above).",
        check: "Nothing to check while every bundle has prices.",
      },
    },
    {
      match: "Holidays",
      help: {
        what: "The studio’s holidays: the US holidays you check, plus your own.",
        where: "Only which sales apply: “weekends and holidays” sales include them, “weekdays only” sales don’t. Holidays don’t change prices by themselves.",
        when: AT_ONCE,
        check: "With such a sale active, start a booking on /book for a holiday.",
      },
    },
    {
      match: "Holidays and special dates",
      help: {
        what: "A date charged at weekend prices on a weekday (such as a holiday), or at weekday prices on a weekend.",
        where: "Studio prices for that date on /book.",
        when: NEW_BOOKINGS,
        check: "Start a booking on /book for that date and check the price.",
      },
    },
    {
      match: "*",
      help: {
        what: "This price list: a price per length for weekdays and weekends (bundles have one price for every day). Clear a price to remove that length.",
        where: "/rates, the studio pages and /book.",
        when: NEW_BOOKINGS,
        check: "Open /rates to see the saved prices.",
      },
    },
  ],
  "/admin/equipment": [
    {
      match: "Add equipment",
      help: {
        what: "A new piece of equipment: its category, brand and model, dimensions, price per appointment, how many you have and its studio. Its picture is added after.",
        where: "The booking page (/book) and the Equipment & Add-ons page (/equipment).",
        when: AT_ONCE,
        check: "Start a booking on /book: it is listed with the equipment after the time.",
      },
    },
    {
      match: "*",
      help: {
        what: "This item: its details, its picture, the days it is out for repairs, and its reservations from now on.",
        where: "The booking page (/book) and the Equipment & Add-ons page (/equipment). It can't be reserved when all are taken at that time (with the turnaround) or while it is out.",
        when: AT_ONCE,
        check: "Start a booking on /book on a day it is free: it can be chosen.",
      },
    },
  ],
  "/admin/equipment-calendar": [
    {
      match: /^[A-Z][a-z]+day, /,
      title: "The day",
      help: {
        what: "The day shown. The arrows go a day back or forward; or choose a day.",
        where: "Only here.",
        when: "As it stands now.",
        check: "Choose a day with bookings.",
      },
    },
    {
      match: "Reserved",
      help: {
        what: "Each piece of equipment or prop reserved this day, with the studio, the appointment and client, the time and how many.",
        where: "Only here. Each appointment also lists what it reserved.",
        when: "As it stands now: a booking moved or canceled frees what it held at once.",
        check: "Open an appointment from the list: its equipment is listed there.",
      },
    },
    {
      match: "Free all day",
      help: {
        what: "What nobody has reserved this day.",
        where: "Only here.",
        when: "As it stands now.",
        check: "Reserve one on /book for this day: it moves to Reserved.",
      },
    },
  ],
  "/admin/props": [
    {
      match: "Add a prop",
      help: {
        what: "A new prop or piece of equipment clients can reserve, with its price, how many there are and the studios it goes with. Its picture is added after.",
        where: "The add-ons step of the booking page (/book).",
        when: AT_ONCE,
        check: "Start a booking on /book for one of its studios: it is listed with the add-ons.",
      },
    },
    {
      match: "*",
      help: {
        what: "This prop: its details, its picture, the days it is away and its reservations from now on.",
        where: "The booking page (/book), with its picture beside its name. It is not offered at a time when all are reserved, nor on its away days.",
        when: AT_ONCE,
        check: "Start a booking on /book on a day it is free: it is listed with the add-ons.",
      },
    },
  ],
  "/admin/setups": [
    {
      match: "Add a setup",
      help: {
        what: "A new styled setup: its studio, first and last day, description and highlights. Its pictures are added after.",
        where: "The Styled Setups page (/styled-setups), and a note on the booking page for that studio on its days.",
        when: AT_ONCE,
        check: "Open /styled-setups.",
      },
    },
    {
      match: "*",
      help: {
        what: "This setup: its details and its pictures, in their order.",
        where: "The Styled Setups page (/styled-setups), as current, upcoming or past by its days; and a note on /book for its studio on its days.",
        when: AT_ONCE,
        check: "Open /styled-setups and find it.",
      },
    },
  ],
  "/admin/hours": [
    {
      match: "Blocked time",
      help: {
        what: "Where to block a time in a studio: Availability & Blocked Time.",
        where: "Nothing here changes; the link leads there.",
        when: "-",
        check: "Open Availability & Blocked Time in the menu.",
      },
    },
    {
      match: /: opening hours$/,
      help: {
        what: "When this studio opens and closes, day by day, and the days it is closed.",
        where: "The times offered on the booking page (/book), and the opening hours a website page shows in its address box.",
        when: "At once, for bookings made from then on. Bookings already made are not moved.",
        check: "Start a booking on /book for this studio: the first and last times follow these hours.",
      },
    },
  ],
  "/admin/schedule": [
    {
      match: /^[A-Z][a-z]+ \d{4}$/,
      title: "The month",
      help: {
        what: "Shifts and the times people can’t work, day by day, each person in their own color. Tick days to mark them unavailable or, if you manage the schedule, to assign a shift.",
        where: "Only here. Bookings are not affected.",
        when: "As it stands now.",
        check: "The arrows show the months before and after; the names above the calendar show one person at a time.",
      },
    },
    {
      match: /upcoming shifts$/i,
      help: {
        what: "Shifts from today on. Whoever manages the schedule can change or remove each one.",
        where: "Only here.",
        when: "At once.",
        check: "A shift changed here moves on the calendar above.",
      },
    },
    {
      match: /^(Unavailable|When you can't work)$/,
      help: {
        what: "The days and hours marked as unavailable, from today on. Remove one when the person can work after all.",
        where: "Only here. Client bookings are not affected.",
        when: "At once.",
        check: "A removed day disappears from the calendar above.",
      },
    },
  ],
  "/admin/availability": [
    {
      match: "Block time",
      help: {
        what: "Blocks a time, a day, several days or a day every week, in one studio or all of them, with a reason.",
        where: "Those times are not offered on the booking page (/book), for studios, bundles and sessions alike, and are shaded on the calendar.",
        when: "At once. A block cannot cover an appointment: move or cancel it first.",
        check: "Start a booking on /book for that studio and day: the blocked times are not offered.",
      },
    },
    {
      match: /^[A-Z][a-z]+ \d{4}$/,
      title: "The month",
      help: {
        what: "The month at a glance: the days with blocked time are marked.",
        where: "Only here.",
        when: "As it stands now.",
        check: "The arrows show the months before and after.",
      },
    },
    {
      match: "Upcoming blocks",
      help: {
        what: "Every block from today on. You can edit or remove each one.",
        where: "Once a block is removed, its times show again on the booking page (/book).",
        when: AT_ONCE,
        check: "Start a booking on /book for that day.",
      },
    },
  ],
  "/admin/photography": [
    {
      match: "How it works",
      help: {
        what: "How a photography session is offered: only when both a studio and the photographer are free.",
        where: "The photography booking page (/book/photography).",
        when: "-",
        check: "-",
      },
    },
    {
      match: "Working hours",
      help: {
        what: "The hours the photographer works, by day of the week.",
        where: "The times offered on /book/photography.",
        when: AT_ONCE,
        check: "Open /book/photography and choose a day.",
      },
    },
    {
      match: "Blocked time",
      help: {
        what: "Days off and hours when the photographer cannot take a session.",
        where: "No session is offered then on /book/photography. Studio rentals are not affected.",
        when: AT_ONCE,
        check: "Open /book/photography on that day.",
      },
    },
    {
      match: "Photos",
      help: {
        what: "The photos shown for photography, in their order, chosen from the picture library.",
        where: "Wherever a website page has a Gallery set to “The photos chosen under Admin → Photography” (the Photography page, /services, has one). This card says if no published page shows them.",
        when: "At once: no Publish needed here. Adding a gallery to a page needs that page published.",
        check: "Open /services.",
      },
    },
    {
      match: "Sessions offered",
      help: {
        what: "The sessions clients can book: studio, length, price and what is included. The price includes the studio.",
        where: "The photography booking page (/book/photography).",
        when: NEW_BOOKINGS,
        check: "Open /book/photography: the sessions and prices are there.",
      },
    },
  ],
  "/admin/content": [
    {
      match: "How it works",
      help: {
        what: "How a content creation session is offered: only when both a studio and the content creator are free.",
        where: "The content creation booking page (/book/content).",
        when: "-",
        check: "-",
      },
    },
    {
      match: "Working hours",
      help: {
        what: "The hours the content creator works, by day of the week.",
        where: "The times offered on /book/content.",
        when: AT_ONCE,
        check: "Open /book/content and choose a day.",
      },
    },
    {
      match: "Blocked time",
      help: {
        what: "Days off and hours when the content creator cannot take a session.",
        where: "No session is offered then on /book/content. Studio rentals are not affected.",
        when: AT_ONCE,
        check: "Open /book/content on that day.",
      },
    },
    {
      match: "Sessions offered",
      help: {
        what: "The sessions clients can book: studio, length, price and what is included. With none, none is offered.",
        where: "The content creation booking page (/book/content).",
        when: NEW_BOOKINGS,
        check: "Open /book/content.",
      },
    },
  ],
  "/admin/website": [
    {
      match: "Pages",
      help: {
        what: "Every page of the website, and new ones: their text, pictures, galleries, videos, buttons and the studio’s own data.",
        where: "The website’s public pages.",
        when: "Only once a page is published: until then your change is a draft that only the admin sees in its preview.",
        check: "“Preview” in a page’s editor; after Publish, open the page in a private window.",
      },
    },
    {
      match: "Design",
      help: {
        what: "Colors, fonts, sizes, buttons and spacing for the whole website.",
        where: "Every public page.",
        when: "Only once published.",
        check: "The design editor’s preview; after Publish, any public page.",
      },
    },
    {
      match: "Header, menu & footer",
      help: {
        what: "The studio’s name, logo, address and phone, the menu and its booking button, the announcement bar, the footer and social links.",
        where: "The top and bottom of every public page.",
        when: "Only once published.",
        check: "The editor’s preview; after Publish, any public page.",
      },
    },
    {
      match: "Pictures",
      help: {
        what: "The picture library: every picture and video the website can show, each with its description. Collections group them in sets.",
        where: "Nowhere by itself. A picture shows once it is chosen somewhere: in a page’s block (then publish the page), in a collection a gallery shows, or as a studio’s, prop’s, setup’s or photography photo.",
        when: "The library changes at once; a page that newly uses a picture shows it once that page is published.",
        check: "Open the page, studio or prop where you chose it.",
      },
    },
    {
      match: "Your fonts",
      help: {
        what: "Fonts of your own, added as files, for the design to use.",
        where: "Nowhere until the design uses one and is published.",
        when: "Once the design using it is published.",
        check: "Choose it under Design, preview, then publish.",
      },
    },
  ],
  "/admin/website/pages": [
    {
      match: "Old addresses",
      help: {
        what: "Addresses other sites and search engines still have (the old website’s too), each sent on to where its page is now.",
        where: "Someone who opens an old address lands on the new page.",
        when: "At once. One is added by itself when a published page gets a new address.",
        check: "Open the old address: it leads to the new one.",
      },
    },
  ],
  "/admin/website/design": [
    {
      match: "History",
      help: {
        what: "Every published version of the design. One can be brought back.",
        where: "A version brought back is a draft: visitors see it only once you publish it.",
        when: "Once published.",
        check: "Preview it before publishing.",
      },
    },
  ],
  "/admin/website/navigation": [
    {
      match: "History",
      help: {
        what: "Every published version of the header, menu and footer. One can be brought back.",
        where: "A version brought back is a draft: visitors see it only once you publish it.",
        when: "Once published.",
        check: "Preview it before publishing.",
      },
    },
  ],
  "/admin/website/media": [
    {
      match: "Add pictures",
      help: {
        what: "Adds pictures to the library. Each needs a description of what it shows before it can be used.",
        where: "Nowhere by itself: choose it in a page’s block, or as a studio’s, a prop’s, a setup’s or a photography photo.",
        when: "In the library at once; on the website once chosen somewhere (and that page published).",
        check: "Find it in the list below, then where you chose it.",
      },
    },
    {
      match: "Videos",
      help: {
        what: "Video files for the website.",
        where: "Nowhere by itself: put its address in a page’s Video block, then publish the page.",
        when: "Once that page is published.",
        check: "Open the page after publishing.",
      },
    },
  ],
  "/admin/website/fonts": [
    {
      match: "Add a font",
      help: {
        what: "A font of your own, with the license you hold for it. Its files are added in the next step.",
        where: "Nowhere until the design uses it and is published.",
        when: "Once the design using it is published.",
        check: "Choose it under Design, and preview.",
      },
    },
  ],
  "/admin/forms": [
    {
      match: "Studio policies",
      help: {
        what: "The policies every client reads and accepts at checkout: the Studio Policies page.",
        where: "The policies step of the booking page (/book), and the Policies page (/policies). Each booking keeps the version accepted.",
        when: "Once that page is published in the page editor.",
        check: "Open /policies, or reach the policies step on /book.",
      },
    },
    {
      match: "Intake questions",
      help: {
        what: "The questions and statements to initial asked at checkout, for the studios and kinds of booking each is for. Each can be changed, ordered, taken off or deleted.",
        where: "The policies step of the booking page (/book). Answers are kept on the booking.",
        when: "Only once published: a new question is a draft.",
        check: "“Preview the booking form” below, then a booking on /book.",
      },
    },
    {
      match: "Add a question",
      help: {
        what: "A new question or statement to initial: its kind, answers, studios, kinds of booking and the days it is asked.",
        where: "The policies step of the booking page (/book).",
        when: "Not until you publish it in the list above.",
        check: "“Preview the booking form” shows drafts too.",
      },
    },
    {
      match: "Preview the booking form",
      help: {
        what: "Shows the questions and statements a booking of the studio, kind and day you choose would be asked, drafts included.",
        where: "Only here: nothing is saved.",
        when: "-",
        check: "Choose a studio, kind and day, and press Show.",
      },
    },
    {
      match: "Agreements and waivers",
      help: {
        what: "Agreements beside the policies, such as a waiver or a photography agreement. Each can be changed and published, or taken off.",
        where: "The policies step of the booking page (/book), for the studios and kinds of booking each is for. Each booking keeps the version its client accepted.",
        when: "Once published.",
        check: "Make a booking on /book of a kind it is for.",
      },
    },
    {
      match: "Add an agreement",
      help: {
        what: "A new agreement: its title, text, studios and kinds of booking.",
        where: "The policies step of the booking page (/book).",
        when: "Saved as a draft: clients read it once you publish it.",
        check: "Publish it in the list above, then book on /book.",
      },
    },
  ],
  "/admin/emails": [
    {
      match: "*",
      help: {
        what: "The emails in this group, when each is sent, and whether it uses the default or your custom template. Open one to edit it.",
        where: "Client inboxes, or the studio’s for studio notifications. The website itself doesn’t change.",
        when: "For emails sent after you save.",
        check: "Open an email to preview it with a sample booking.",
      },
    },
  ],
  "/admin/staff": [
    {
      match: "How staff access works",
      help: {
        what: "The three access levels: owners, Studio Attendants and Photographers.",
        where: "Admin only.",
        when: "-",
        check: "See the settings below for what each level can do.",
      },
    },
    {
      match: "What Studio Attendants can do",
      help: {
        what: "What every Studio Attendant can do beyond managing bookings.",
        where: "Their admin menu and pages.",
        when: "Right away, for every attendant, on their next page.",
        check: "Ask an attendant to reload the admin.",
      },
    },
    {
      match: "What Photographers can do",
      help: {
        what: "What every Photographer can do beyond managing bookings and their own schedule.",
        where: "Their admin menu and pages.",
        when: "Right away, for every photographer, on their next page.",
        check: "Ask a photographer to reload the admin.",
      },
    },
    {
      match: "Add a staff member",
      help: {
        what: "Gives someone access to the admin at the level you choose.",
        where: "They sign in at /account with that email address and a code sent to it.",
        when: AT_ONCE,
        check: "Ask them to sign in and check their menu.",
      },
    },
  ],
  "/admin/settings": [
    {
      match: "Contact form messages",
      help: {
        what: "The email address that receives messages from the Contact page.",
        where: "Messages sent through /contact go here. Replying answers the visitor directly.",
        when: "For messages sent after you save.",
        check: "Send a test message through /contact.",
      },
    },
    {
      match: "Getting in",
      help: {
        what: "How clients get into the building, such as the door code and directions.",
        where: "Confirmation emails, and the client’s booking page until their visit ends. Never on public pages.",
        when: "Confirmation emails sent after you save. Booking pages update right away.",
        check: "Open a confirmed booking’s page from its email.",
      },
    },
    {
      match: "Book page message",
      help: {
        what: "The message at the top of the Book page.",
        where: "/book, above the booking steps.",
        when: AT_ONCE,
        check: "Open /book.",
      },
    },
    {
      match: "Booking",
      help: {
        what: "Minimum notice, how far ahead clients can book, start times, checkout hold, reminder emails and guest limits.",
        where: "The days and times offered on /book, and reminder emails.",
        when: NEW_BOOKINGS,
        check: "Start a booking on /book and look at the first available day and times.",
      },
    },
    {
      match: "Cancellations and rescheduling",
      help: {
        what: "Refund windows, late cancellation credit, rescheduling limits and fees, and what's returned after a cancellation.",
        where: "What clients get when they cancel or reschedule, the policies step of /book, and the figures on the FAQ and Policies pages.",
        when: NEW_BOOKINGS,
        check: "Open /policies: the figures match these settings.",
      },
    },
    {
      match: "Loyalty program",
      help: {
        what: "The free hour regular clients earn: how many visits it takes, when it expires, and when a visit counts.",
        where: "Client emails (stamps and free hours) and their account page (/account/rewards).",
        when: "From the next visit counted.",
        check: "Open a client under Customers to see their stamps.",
      },
    },
    {
      match: "Memberships",
      help: {
        what: "What members pay on weekends, and when canceled hours are returned.",
        where: "Member bookings on /book and their hour balance.",
        when: NEW_BOOKINGS,
        check: "Book a weekend time on /book as a member.",
      },
    },
    {
      match: "Records",
      help: {
        what: "How long sent emails, sign-in history and the client-details access log are kept.",
        where: "Admin only. Bookings, payments and clients are always kept.",
        when: "Older entries are deleted daily.",
        check: "-",
      },
    },
  ],
  // A booking's own page (Calendar → an appointment → "Open the full page", or Bookings → a booking).
  "/admin/appointments/*": [
    {
      match: /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/,
      title: "This booking",
      help: {
        what: "The booking at a glance: its day, time, studio, client, add-ons, notes, reference and status label.",
        where: "The client sees the same booking on their booking page and in their account (/account).",
        when: "As it stands now.",
        check: "The client’s name opens their customer page, with their other bookings.",
      },
    },
    {
      match: /^(Made in test mode|A real booking)$/,
      help: {
        what: "Whether this booking’s money was real or Square’s test money.",
        where: "Only here.",
        when: "-",
        check: "-",
      },
    },
    {
      match: /waits$/,
      help: {
        what: "A cancellation or a release the client asked for, held back because Square could not yet say whether a payment link was paid. The booking keeps its time meanwhile.",
        where: "The client’s booking page says it is waiting. The owners were emailed.",
        when: "It is finished by itself once Square answers, or by an owner here.",
        check: "Reload this page: the card is gone once it is done.",
      },
    },
    {
      match: "Status",
      help: {
        what: "The appointment’s status: Confirmed, Checked In, Completed, Rescheduled, No Show or Reschedule Pending. Each is explained under its button.",
        where: "The calendar and the day sheet. A visit is marked Completed automatically shortly after it ends (30 minutes by default: Settings → Loyalty program, “Count a visit after”), unless it was marked No Show. Completed visits earn a loyalty stamp and get a review request; no-shows don’t.",
        when: AT_ONCE,
        check: "The calendar shows the label on the appointment.",
      },
    },
    {
      match: "Reschedule",
      help: {
        what: "Moves the booking to another available day or time. Owners can choose any time.",
        where: "The old time opens up on /book and the new one is taken. The client is emailed the new time (“Booking rescheduled by staff”).",
        when: AT_ONCE,
        check: "The calendar shows it at the new time.",
      },
    },
    {
      match: "Edit booking",
      help: {
        what: "Changes the booking’s studios, length, guests or add-ons, and recalculates the price.",
        where: "The client is emailed the changes (“Booking changed by staff”). If the price goes up, the difference is due; if it goes down, a refund is owed.",
        when: AT_ONCE,
        check: "The Price and Payment sections below show the new amounts.",
      },
    },
    {
      match: "Price",
      help: {
        what: "What the booking costs, line by line: studio time, add-ons, discounts, tax.",
        where: "The same figures are on the client’s booking page and receipt.",
        when: "As it stands now.",
        check: "-",
      },
    },
    {
      match: "Extra charges",
      help: {
        what: "Charges added after the booking was made: overtime, cleaning or damage. Each can be cancelled.",
        where: "The client’s receipt and what they still owe: collect it at the studio, or with a payment link.",
        when: AT_ONCE,
        check: "The Payment card shows the new balance.",
      },
    },
    {
      match: "Payment",
      help: {
        what: "What was paid, what is still owed, and the payments themselves. A payment taken at the studio is recorded here; a payment link can be emailed; a card payment can be refunded.",
        where: "The client’s booking page and receipt. The client is emailed a receipt, a payment link or a refund notice.",
        when: AT_ONCE,
        check: "The client’s receipt shows the payment.",
      },
    },
    {
      match: "Pet fee",
      help: {
        what: "The booking’s pet fee. It is not refunded to a card: if the pet did not come, it can be returned as studio credit.",
        where: "Returned, the client is emailed a credit code.",
        when: AT_ONCE,
        check: "“Go to Codes” leads to where it is returned.",
      },
    },
    {
      match: "History",
      help: {
        what: "Every change to this booking: what, when and by whom.",
        where: "Only the admin.",
        when: "-",
        check: "-",
      },
    },
  ],
  // A customer's own page (Customers → a customer).
  "/admin/loyalty": [
    {
      match: "Overview",
      help: {
        what: "How many clients have a stamp or a reward, and how many free hours were issued, redeemed, left unused, expired or canceled.",
        where: "Only here.",
        when: "Shows the current state.",
        check: "The counts match the list under By code.",
      },
    },
    {
      match: "Reward codes",
      help: {
        what: "Every free hour code, newest first: who has it, when it was issued and expires, its status, and the appointment it paid for.",
        where: "The same codes are under Codes and on each client's page and account.",
        when: "Shows the current state.",
        check: "Search for a code, or filter by status and the date it was issued.",
      },
    },
    {
      match: "Clients",
      help: {
        what: "Each client with a stamp or a reward: their stamps, how many toward the next free hour, and their rewards. Open one to see the visits that gave stamps.",
        where: "Changes to stamps and rewards are made on the client's page, with a reason, and recorded there.",
        when: "Shows the current state.",
        check: "Search by name, email or code.",
      },
    },
  ],
  "/admin/customers/*": [
    {
      match: "Contact",
      help: {
        what: "The client’s email address and phone number, as they gave them when booking.",
        where: "Only the admin. The client can change their email address in their account (/account).",
        when: "-",
        check: "-",
      },
    },
    {
      match: "Loyalty stamps",
      help: {
        what: "The client’s stamps toward a free hour. Stamps can be added or taken away here.",
        where: "The client’s account (/account/rewards).",
        when: AT_ONCE,
        check: "-",
      },
    },
    {
      match: "Rewards",
      help: {
        what: "The free hours the client has earned, and whether each is used. A reward can be canceled or restored.",
        where: "The client’s account (/account/rewards), and the code they type on /book.",
        when: AT_ONCE,
        check: "-",
      },
    },
    {
      match: "Credit and discount codes",
      help: {
        what: "The codes that belong to this client: credit, reschedule codes, free hours, discounts, and what each is worth now.",
        where: "The client types them at the payment step of /book.",
        when: "As it stands now.",
        check: "Codes → “Check a code’s balance”.",
      },
    },
    {
      match: "Appointments",
      help: {
        what: "The client’s upcoming and past bookings. Each opens its own page.",
        where: "The client’s account (/account/appointments).",
        when: "As it stands now.",
        check: "-",
      },
    },
    {
      match: "Payments and receipts",
      help: {
        what: "What the client still owes, and their receipts to open or download.",
        where: "The client’s account (/account/receipts).",
        when: "As it stands now.",
        check: "-",
      },
    },
    {
      match: "Who opened this customer’s records",
      help: {
        what: "Each time someone of the studio opened this page or downloaded a receipt of this client’s. Only owners see it.",
        where: "Only here.",
        when: "Kept as long as Settings → Records says.",
        check: "-",
      },
    },
  ],
  // An email's own page (Emails → an email).
  "/admin/emails/*": [
    {
      match: "Preview",
      help: {
        what: "The email as it will be sent, with sample booking details.",
        where: "Only here. Nothing is sent.",
        when: "Updates as you type, before you save.",
        check: "-",
      },
    },
    {
      match: "Placeholders",
      help: {
        what: "The details the site fills in, such as the client’s name, the time or the amount paid, and how to use them in the text.",
        where: "Each email sent.",
        when: "-",
        check: "The preview shows them filled in.",
      },
    },
  ],
};

/**
 * The "i" at the top of a page that is part of a menu page but explains itself better than its menu page would: the
 * Website's pages, a booking's, a customer's, an email's. The longest address that fits wins.
 */
const SUBPAGE_HELP: { path: string; title: string; help: PageHelp }[] = [
  {
    path: "/admin/website/pages",
    title: "Pages",
    help: {
      what: "The website’s pages: each made of blocks (headings, text, pictures, galleries, videos, buttons, the studio’s own data), and new pages. A page can be published, taken offline, given a new address, or started again as it was built.",
      where: "The public page at its address.",
      when: "Not until you press Publish in the page’s editor. Until then your change is a draft, saved by itself, that only the admin sees in the preview. Every published version is kept and can be brought back.",
      check: "“Preview” in the editor shows the draft; after Publish, open the page in a private window.",
    },
  },
  {
    path: "/admin/website/design",
    title: "Design",
    help: {
      what: "The look of the whole website: colors, fonts, the size and weight of headings and text, buttons and spacing.",
      where: "Every public page.",
      when: "Not until you press Publish. The preview shows the draft.",
      check: "After Publish, open any public page in a private window.",
    },
  },
  {
    path: "/admin/website/navigation",
    title: "Header, menu & footer",
    help: {
      what: "The studio’s name and logo, the address and phone, the menu and its booking button, the announcement bar, the footer and the social links.",
      where: "The top and bottom of every public page.",
      when: "Not until you press Publish. The preview shows the draft.",
      check: "After Publish, open any public page in a private window.",
    },
  },
  {
    path: "/admin/website/media/collections",
    title: "Collections",
    help: {
      what: "Sets of pictures from the library, in your order, with a first and last day if they are seasonal.",
      where: "A page’s gallery set to a collection shows its pictures.",
      when: "At once on a published page that already shows the collection: adding a picture to it shows it there, with no Publish. Outside its days a collection shows nothing.",
      check: "Open the page whose gallery shows the collection.",
    },
  },
  {
    path: "/admin/website/media",
    title: "Pictures",
    help: {
      what: "The picture library: every picture and video the website can show, each with a description of what it shows.",
      where: "Nowhere by itself. A picture shows once it is chosen somewhere: in a page’s block (then publish the page), in a collection a gallery shows, or as a studio’s, prop’s, setup’s or photography photo.",
      when: "The library changes at once (a new description shows at once wherever the picture is used); a page that newly uses a picture shows it once that page is published.",
      check: "Open the page, studio or prop where you chose it.",
    },
  },
  {
    path: "/admin/website/fonts",
    title: "Your fonts",
    help: {
      what: "Fonts of your own, added as files, with the license you hold for each.",
      where: "Nowhere until the design uses one.",
      when: "Once the design that uses it is published.",
      check: "Choose it under Design, preview, publish.",
    },
  },
  {
    path: "/admin/calendar/new",
    title: "New booking",
    help: {
      what: "A booking you make for a client: first the studio, day and length, then the time and the client.",
      where: "The calendar, the client’s account, and the booking page (/book), where the time is no longer offered. The client is emailed a confirmation.",
      when: "Once you press “Book for the client”.",
      check: "The appointment opens after booking.",
    },
  },
  {
    path: "/admin/appointments",
    title: "A booking",
    help: {
      what: "Everything about one booking: its details, status label, moving it, changing it, its price, extra charges, payments, pet fee and history.",
      where: "What you change reaches the calendar, the client’s booking page and account, and the booking page’s free times. The client is emailed when the booking is moved, changed or cancelled, and for payments.",
      when: AT_ONCE,
      check: "Each card’s own “i” says more.",
    },
  },
  {
    path: "/admin/customers/",
    title: "A customer",
    help: {
      what: "Everything about one client: contact details, loyalty stamps and rewards, codes, appointments, payments and receipts.",
      where: "The client sees the same in their account (/account).",
      when: "As it stands now.",
      check: "Each card’s own “i” says more.",
    },
  },
  {
    path: "/admin/emails/",
    title: "An email",
    help: {
      what: "The wording of this email: its subject and text, with the parts the site fills in.",
      where: "In the inbox of whoever it is sent to. Nothing on the website changes.",
      when: "For the emails sent after you save. “Use the default template” switches back to the original.",
      check: "The Preview shows it as it will be sent.",
    },
  },
];

/** The "i" of the page at this address, when it has one of its own. */
export function subpageHelp(path: string): { title: string; help: PageHelp } | undefined {
  return SUBPAGE_HELP.filter((page) => path === page.path || path.startsWith(page.path.endsWith("/") ? page.path : `${page.path}/`)).sort((a, b) => b.path.length - a.path.length)[0];
}

/** The "i" of the section with this heading on this page, if it has one: its name and its words. */
export function sectionHelpFor(path: string, heading: string): { title: string; help: PageHelp } | undefined {
  // A page of its own address, or one of many under a "/*" key: a booking's, a customer's, an email's.
  const sections = SECTION_HELP[path] ?? Object.entries(SECTION_HELP).find(([key]) => key.endsWith("/*") && path.startsWith(key.slice(0, -1)))?.[1];
  if (!sections) return undefined;
  const found =
    sections.find((section) => (typeof section.match === "string" ? section.match === heading : section.match.test(heading))) ??
    (heading ? sections.find((section) => section.match === "*") : undefined);
  return found && { title: found.title ?? heading, help: found.help };
}
