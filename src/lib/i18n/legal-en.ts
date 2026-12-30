import { siteNames } from "./config";

/** Privacy notice, terms and help. When the meaning changes, also change `legal.terms_version` in site_settings. */
export const legalEn = {
  updated: "Last updated 28 December 2026",
  operator: {
    title: `Who runs ${siteNames.en}`,
    name: "Name",
    company: "Company number",
    address: "Address",
    email: "Email",
    ico: "Data protection registration (ICO)",
    pending: "The operator's name and contact details will be published here before the site opens to members.",
    failed: "We couldn't load the contact details just now. Please refresh the page.",
  },
  admin: {
    title: "Who runs the site",
    intro: "Shown to everyone on the privacy, terms and help pages. Leave a box empty to hide that line. Name, address and email are needed before you open to members. If you run it as a sole trader, use your own full name, and an address where legal papers can reach you.",
  },
  acceptBefore: "I'm 18 or over, and I agree to the",
  acceptAnd: "and have read the",
  beforeJoin: {
    title: "Before you join",
    points: [
      `Deals are between members. ${siteNames.en} isn't the buyer or the seller, and doesn't check items or members.`,
      "Money goes straight from buyer to seller, never through this site. We can't refund it or get it back.",
      "You're responsible for what you post, sell and say.",
      "See an item before you pay for it, and meet somewhere public.",
    ],
    rights: "This doesn't take away your legal rights.",
    accept: "I understand that deals are between members, and that this site doesn't handle the money or check items",
  },
  privacy: {
    title: "Privacy notice",
    intro: "What we collect, why, and what you can ask us to do. We don't sell your details, and we don't use tracking or advertising cookies.",
    sections: {
      collect: {
        title: "What we collect",
        points: [
          "Your account: email address, display name, town or village, language, and the date you agreed to our terms. Your password is stored scrambled, so nobody can read it.",
          "What you post: listings, photos, events, reviews and business pages. These are public, shown with your display name or business name, and search engines such as Google can list them. Your member profile page is kept out of search engines.",
          "Local businesses we list: name, type, address and website, from OpenStreetMap and the Food Standards Agency, until the business joins. If yours is there, you can remove it from its page without an account. We keep the name and place so that we don't list it again.",
          "Jobs you post: the advert, with the email address, phone number or web address you give for applications. Anyone can see these until the job closes.",
          "Messages between members, and messages to our team. Our moderators can see a message between members only after someone reports it.",
          "If you pay us: Stripe takes your card details, not us. We keep the amount, the date and what it was for.",
          "If you register your interest: your email, area and choices. We also keep a scrambled form of your internet address to stop abuse.",
          "If you send us feedback: your message, and your name and email if you give them. Only we read it. We also keep a scrambled form of your internet address for two days to stop abuse. If we act on your idea, we may say so on the site in our own words, without your name.",
          "If you send us music for the radio: the recording, your name, the permission you gave and when. The title, artist name, where you're from and your link can be public. We keep a record of the permission after a track is withdrawn.",
          "Visits: how many there are, which sections are opened, the kind of site people came from (such as Facebook or Google), the kind of device, the language and the country. The country comes from your internet connection; we don't work out your town. We also count clicks to each business's website or booking page. These are totals. We don't keep your internet address or link a visit or click to you or your account.",
          "Moderation records: reports, automatic checks, decisions and the reasons for them, any strikes on your account, and what you say if you ask for a review.",
        ],
        charityPoints: [
          "If you donate to our charity: Stripe and the charity take your details, not us. We keep the amount and date, without your name.",
        ],
        cardPoints: [
          "Resident Puffin Card applications: your name and home address, and how you proved it. If you show us a document, we look at it and hand it back. We never copy or store it.",
          "Puffin Card orders: the name for the card and the address to post it to. When a business scans your card and records a discount, we keep the date and the business.",
          "If your business registers interest in the Puffin Card: your offer idea, the date, and whether we've contacted you. We use your business details or account email to get in touch about it. Withdraw at any time and we delete it.",
        ],
      },
      why: {
        title: "Why we use it",
        points: [
          "To give you the service you signed up for: your account, posts, messages and anything you order (our contract with you).",
          "To keep the site safe, prevent fraud and deal with reports (our legitimate interests and our legal duties).",
          "To see how the site is used and make it better (our legitimate interests). We only use totals.",
          "To read and act on feedback, and reply if you ask us to (our legitimate interests).",
          "To keep payment records for tax (legal duty).",
          `To send you news about ${siteNames.en}, only if you asked for it (your consent, which you can withdraw at any time).`,
        ],
      },
      share: {
        title: "Who helps us run it",
        points: [
          "Supabase stores the database, accounts and uploaded photos. Unlimited Web Hosting UK hosts the website.",
          "If you pay us by card, Stripe handles the payment. Resend sends our emails. If a form shows a security check, Cloudflare provides it, and sees your internet address and details of your browser to tell people from robots.",
          "Some jobs come from Adzuna. Nothing about you is sent to Adzuna unless you open one, which takes you to its website.",
          "Maps load from OpenStreetMap, which sees your internet address and the area you look at when you open one. On a live map, that can be the area around you. If you ask for directions, your own maps app gives them.",
          "If you play the radio, the audio comes from our streaming company, which sees your internet address while you listen.",
          "For the weather, we send your chosen place, or your location to within about a kilometre, to MET Norway without anything that identifies you.",
          "Some of these companies may handle data outside the UK. When they do, the law requires safeguards for it.",
          "If a company takes over running the site from us, your details would pass to it so that your account carries on. We'd tell you at least 30 days before.",
          "We share details with the police or a regulator only when the law requires or allows it.",
        ],
      },
      automatic: {
        title: "Automatic checks and decisions",
        points: [
          "When you post a listing, event or review, an automatic check looks for sexual content, swearing, weapons, drugs and medicines, live animals and scams. It also checks display names and business pages.",
          "It can refuse a post, put a strike on your account, make your posts wait for approval, or ban you, all without a person deciding. The terms explain how strikes work.",
          "We tell you each time and give the reason. You can ask for a review from your account, tell us your side, and a person will look again, with the power to change the decision, and answer within a month.",
          "For some listings we also use Claude, an AI made by Anthropic, a company in the USA. We send it the listing's wording, price, category and photos. We don't send your name, email or account details.",
          "Automatic checks never read messages between members.",
        ],
      },
      device: {
        title: "What we keep on your device",
        points: [
          "Your sign-in, your language, the places you save to My guide, whether you've dismissed the install message, the site's current seasonal theme, and recently viewed pages for when you're offline.",
          "The place you choose for the weather. If you use your location, we keep it to within about a kilometre.",
          "If you open the defibrillator map: a copy of the public list, so it still works with no signal. Your position on this or any other live map is never sent to us or saved.",
          "These make the site work as you asked, so there is no cookie banner. You can clear them in your browser settings.",
          "We count visits, clicks to businesses' websites, and how often adverts are seen and clicked, without storing anything on your device or linking it to you. You can ask not to have your visits and clicks to websites counted, further down this page. If you do, we keep that choice on your device.",
        ],
      },
      keep: {
        title: "How long we keep it",
        points: [
          "Your account, posts and messages: until you ask us to delete them.",
          "Jobs you post: deleted 90 days after they close.",
          "Records of any payments: six years after the end of the tax year.",
          "Interest registrations: until you delete them, or 12 months after launch.",
          "Feedback: 12 months, or until you ask us to delete it.",
          "Visits: a random code for each visit is deleted within an hour of it ending. The totals are kept for two years.",
          "Records of moderation decisions and staff actions: up to six years. Automatic checks that found nothing: 90 days.",
        ],
        cardPoints: [
          "Resident card applications: your full address is deleted once we decide. We keep your postcode so that you needn't prove it again when you renew. Unfinished applications are deleted after a few months.",
          "Delivery addresses for cards: cleared after your card has been posted and any problem with it is settled.",
        ],
      },
      rights: {
        title: "Your rights",
        points: [
          "You can ask for a copy of your details, or ask us to correct, delete, move or stop using them. Contact us using the details on this page and we'll answer within one month.",
          "To close your account, write to us from the email address you signed up with, or message the team from your account.",
          "If you're unhappy with how we've handled your details, please tell us first. You can also complain to the Information Commissioner's Office at ico.org.uk or on 0303 123 1113.",
        ],
      },
    },
  },
  terms: {
    title: "Terms of use",
    intro: `These are the rules for using ${siteNames.en}. They do not affect your legal rights. “We” means the person or company named at the end of this page.`,
    sections: {
      account: {
        title: "Your account",
        points: [
          "You must be 18 or over to have an account.",
          "Give accurate details, keep your password to yourself, and have one account.",
          "A new account may need our approval before it can post, message members or order anything, and we can turn one down. If we do, we tell you why and you can reply. Approving an account doesn't mean we have checked who the member is.",
          "You can close your account at any time by contacting us.",
        ],
      },
      post: {
        title: "What you post",
        points: [
          "You're responsible for what you post. It must be true, legal and yours to share.",
          `You keep ownership of it, and you let us show it on ${siteNames.en} for as long as it's posted.`,
          "Don't post anything illegal, threatening, hateful, abusive, sexual, misleading or fraudulent, or someone else's private details. Please don't swear.",
          "Some things can't be listed at all, such as weapons, medicines, alcohol, tobacco and live animals.",
          "Jobs must be real, pay at least the minimum wage and follow equality law. You can't charge people to apply or start. We check each one before it appears. Applying is between you and the employer.",
          "Reviews must describe a real experience of your own. Businesses can't pay to change or remove them.",
        ],
      },
      members: {
        title: "Buying, selling and giving away",
        points: [
          "A deal is only between the two members. We aren't the seller, the buyer or an agent for either, and we don't check items, or that members are who they say they are.",
          `Money goes straight from buyer to seller, or through a payment or escrow company the two of you choose. It never goes through ${siteNames.en}, so we can't hold it, refund it or get it back.`,
          "If you use an escrow company, its own terms and fees apply. We don't run or recommend one.",
          "If you're selling or giving something away, it must be yours, safe and legal to sell. Describe it honestly, including any faults.",
          "If something is faulty, unsafe, late, not as described or not paid for, settle it with the other member. Report it to us as well, so we can look at their account.",
          "See an item before you pay for it, and follow our safe exchange advice.",
          "If you sell as a business, you must tick “I'm selling as a business” on the listing and follow consumer law.",
        ],
      },
      strikes: {
        title: "Automatic checks and strikes",
        points: [
          "Posts are checked automatically when you send them. If one clearly breaks our rules on sexual content, swearing, weapons, drugs, live animals or scams, we don't publish it and we add a strike to your account. If the check isn't sure, a person decides and there is no strike.",
          "The first strike is a warning. At two strikes, your posts wait for approval. At three, your account is banned. A strike lasts 12 months.",
          "Our team can also give a strike, or limit an account straight away for something serious.",
          "We tell you about every strike and why. If you think one is wrong, choose “Ask for a review” in your account. A person will look at it and answer within a month.",
        ],
      },
      report: {
        title: "Reports, removals and appeals",
        points: [
          "Use the Report button on a listing, job or message, or contact us. You don't need an account to email us about illegal content.",
          "We look at every report. We take illegal content down as soon as we can once we know about it, and we may tell the police.",
          "We can remove posts, or limit or close accounts, that break these rules.",
          "If we remove something of yours, or you think we got a decision wrong, tell us why and we'll look at it again and reply.",
        ],
      },
      plans: {
        title: "Business plans and adverts",
        points: [
          "If you buy a plan, the price is shown before you pay. Monthly and yearly plans renew by themselves until you cancel.",
          "Cancel at any time from your business page. You keep the plan until the end of the time you've paid for, and we don't refund part of a period unless we're at fault.",
          "Adverts are checked before they appear, and are always marked as sponsored. If we turn one down, we'll tell you why so you can change it.",
          "Paying never changes ratings, reviews or moderation decisions.",
        ],
      },
      card: {
        title: "Puffin Card",
        points: [
          "The resident card is for people whose home is on Anglesey. We check your address first, and can cancel a card if the details were wrong or you move away.",
          "Cards are for one person and can't be lent or sold.",
          "If there is a price or a fee, it is shown before you order or apply. You pay once, and the card doesn't renew by itself.",
          "You can cancel within 14 days of ordering for a full refund, as long as your card hasn't been printed yet. Cards are printed with your name, so we can't refund one for a change of mind after that.",
          "If your card is faulty, wrong or never arrives, we'll replace or refund it.",
          "Refunds go back to the card you paid with, within 14 days of us agreeing them.",
          "Each business decides its own offer and can change it. The Puffin Card page shows current offers.",
        ],
      },
      donations: {
        title: "Donations to our charity",
        points: [
          "A donation is a gift from you to the charity named on the page. It is paid directly to the charity, less Stripe's card fee.",
          "Donations are one-off and don't renew. If you give by mistake, contact us and we'll ask the charity to refund you.",
        ],
      },
      info: {
        title: "Information on the site",
        points: [
          "Bus and train times, weather warnings, road and bridge alerts, opening details, hygiene ratings and Adzuna's job adverts come from other organisations and can change. Check with them before you rely on it.",
          "We work to keep the site running but can't promise it will always be available.",
        ],
      },
      law: {
        title: "Responsibility and law",
        points: [
          "We're responsible for loss we cause by breaking these terms or not taking reasonable care, if it was foreseeable.",
          "We aren't responsible for deals between members, or for what members post, sell or do, unless we've caused the loss ourselves in one of those ways or the law says we are.",
          "If you break these terms or the law and that costs us money, we may ask you to pay back a fair amount for what we've lost.",
          "If you use the site for a business, we aren't responsible for lost profit, sales or customers.",
          "Nothing here limits responsibility for death or injury caused by negligence, for fraud, or for your rights as a consumer.",
          "The law of England and Wales applies. If you live elsewhere in the UK you can also use your local courts.",
          "A company or community interest company may take over running the site from us. We'd tell members at least 30 days before, you'd keep the same rights, and you could close your account first.",
          "If we change these terms in a way that matters, we'll tell members before it takes effect.",
        ],
      },
    },
  },
  help: {
    title: "Help and contact",
    intro: "Answers to common questions, and how to contact us.",
    contactTitle: "Contact us",
    contactMember: "Message the team from your account",
    contactNote: "Members can message the team from their account. Anyone can use the contact details below.",
    emergency: "We're not an emergency service. In an emergency call 999.",
    sections: {
      join: {
        title: "Joining",
        points: [
          "You can look around without an account. You need one to post, message, review or save searches.",
          "Didn't get the confirmation email? Check your junk folder first, then contact us.",
          "Forgotten your password? Choose “Email me a sign-in link instead” on the sign-in page.",
        ],
      },
      list: {
        title: "Giving away and selling",
        points: [
          "Freebay is for things you're giving away. For Sale is for things with a price. Both are free to use.",
          "Listings are checked when you publish them. Some wait for a person to look, often because they have photos.",
          "Mark an item as gone when it's been collected, so people stop asking.",
        ],
      },
      business: {
        title: "Businesses",
        points: [
          "A basic listing is free. Add your business from your account.",
          "Is a detail about your business or a place wrong? Tell us and we'll check it.",
        ],
      },
      wrong: {
        title: "Something wrong?",
        points: [
          "Got a strike you don't agree with? Open your account and choose “Ask for a review”.",
          "Use Report on a listing or message. Reports are private.",
          "If you've lost money to fraud, contact your bank, then Report Fraud on 0300 123 2040 or at reportfraud.police.uk.",
        ],
      },
    },
  },
};
