import { siteNames } from "./config";
import { communityEn } from "./community-en";
import { defibEn } from "./defib-en";
import { liveMapEn } from "./live-map-en";
import { helpNearEn } from "./help-near-en";
import { historyEn } from "./history-en";
import { exploreEn } from "./explore-en";
import { spotsEn } from "./spots-en";
import { searchEn } from "./search-en";
import { welshEn } from "./welsh-en";
import { feedbackEn } from "./feedback-en";
import { legalEn } from "./legal-en";
import { newsEn } from "./news-en";
import { travelEn } from "./travel-en";
import { reviewsEn } from "./reviews-en";
import { appEn } from "./app-en";
import { supportEn } from "./support-en";
import { passEn } from "./pass-en";
import { photosEn } from "./photos-en";
import { placesEn } from "./places-en";
import { bookingsEn } from "./bookings-en";
import { donationsEn } from "./donations-en";
import { jobsEn } from "./jobs-en";
import { listingsEn } from "./listings-en";
import { visitorsEn } from "./visitors-en";
import { radioEn } from "./radio-en";
import { moderationEn } from "./moderation-en";
import { marketEn } from "./market-en";
import { adminEn } from "./admin-en";
import { businessEn } from "./business-en";
import { advertsEn } from "./adverts-en";
import { foundingEn } from "./founding-en";

// English interface wording. Welsh lives in cy.ts and must define every key here
// (enforced by the type below and by the i18n test). Admin-edited overrides from the
// translations table take precedence at runtime once the admin centre ships.
export const en = {
  meta: {
    siteName: siteNames.en,
    tagline: "Travel, local life and community classifieds for Anglesey",
    description:
      "Live travel, places to eat and visit, what's on, Freebay, For Sale and local businesses for the Isle of Anglesey, in English and Welsh.",
  },
  nav: {
    home: "Home",
    explore: "Explore",
    buySell: "Buy & Sell",
    localInfo: "Local Info",
    directory: "Business directory",
    travel: "Travel",
    eatDrink: "Eat & Drink",
    places: "Places to Visit",
    sport: "Sport & Leisure",
    exploreMap: "Explore Anglesey",
    cameras: "Live Cameras",
    freebay: "Freebay",
    forSale: "For Sale",
    businesses: "Businesses",
    communities: "Communities",
    whatsOn: "What's On",
    updates: "Island Updates",
    jobs: "Jobs",
    defibrillators: "Find a defibrillator",
    learnWelsh: "Learn Welsh",
    help: "Help",
    advertise: "Advertise",
    account: "Account",
    signIn: "Sign in",
    signOut: "Sign out",
    postListing: "Post a listing",
    menu: "Menu",
    closeMenu: "Close menu",
    primary: "Main navigation",
    skipToContent: "Skip to main content",
  },
  search: searchEn,
  language: {
    switchTo: "Cymraeg",
    switchLabel: "Newid i'r Gymraeg",
    current: "English",
  },
  demo: {
    badge: "Demo",
  },
  status: {
    notConnected: "Currently unavailable",
    comingSoon: "This section is coming soon.",
    unavailable: "Unavailable",
    lastUpdated: "Last updated {time}",
    maintenance: `${siteNames.en} is undergoing maintenance. Some features may be unavailable.`,
  },
  home: {
    heroTitle: "Everything Anglesey, in one place",
    heroBody:
      "Travel updates, places to eat and visit, events, free and for-sale items, and trusted local businesses, in English and Welsh.",
    quick: {
      label: "Popular sections",
      travel: { title: "Live Travel", body: "Buses, trains and ferries" },
      whatsOn: { title: "What's On", body: "Events across the island" },
      freebay: { title: "Freebay", body: "Free items to collect" },
      business: { title: "Find a Business", body: "Trades, shops and services" },
    },
    alertsTitle: "Alerts and notices",
    alertsEmpty: "Alerts are currently unavailable.",
    slideshow: "Photos of Anglesey",
    slideOf: "{n} of {total}",
    slidePrevious: "Previous photo",
    slideNext: "Next photo",
    slidePause: "Pause the photos",
    slidePlay: "Play the photos",
    outTitle: "Explore Anglesey",
    outBody: "Places to visit, where to eat, what's on and how to get there.",
    ideasTitle: "Ideas for a day out",
    lifeTitle: "Community and local services",
    lifeBody: "Buy, sell and give away items, find local businesses and read the latest island news.",
    communitiesTitle: "Find your community",
    communitiesBody: "Local services, bus routes and councillors for every community on the island.",
    communitiesAll: "All communities",
    photoCredits: "Photos",
    latestListings: "Latest Freebay and For Sale",
    latestListingsEmpty: "No listings at present.",
    featuredEvents: "What's on soon",
    featuredEventsEmpty: "No upcoming events at present.",
    registerInterestTitle: "Register your interest",
    registerInterestBody: `Be notified when ${siteNames.en} opens, or claim a free founding listing for your business.`,
    registerInterestCta: "Register interest",
    followTitle: `Follow ${siteNames.en}`,
    followBody: "Island facts, quizzes and place names, in Welsh and English.",
    joinTitle: `Join ${siteNames.en}`,
    joinBody: "Create a free account to post on Freebay and For Sale, message other members and list your business.",
    joinCta: "Create an account",
  },
  modules: {
    travel: { title: "Travel", body: "Buses, trains, ferries, roads, bridges, parking and EV charging across Anglesey and to Bangor." },
    eatDrink: { title: "Eat & Drink", body: "Restaurants, pubs, cafés, takeaways and more across the island." },
    places: { title: "Places to Visit", body: "Beaches, castles, walks, nature reserves and attractions." },
    sport: { title: "Sport & Leisure", body: "Leisure centres, bowling greens, golf, clubs and halls." },
    freebay: { title: "Freebay", body: "Give away and collect free items locally." },
    forSale: { title: "For Sale", body: "Buy and sell locally. Payment is arranged privately between members." },
    businesses: { title: "Businesses", body: "Trades, services and shops on Anglesey and serving the island." },
    communities: { title: "Communities", body: "Your nearest surgery, pharmacy, police team, buses and councillors, for every community on the island." },
    whatsOn: { title: "What's On", body: "Shows, festivals, music, markets, sport and Welsh cultural events." },
    jobs: { title: "Jobs", body: "Local vacancies, and somewhere to advertise your own." },
    updates: { title: "Island Updates", body: "Notices, official weather warnings and local news headlines." },
    help: { title: "Help", body: `How ${siteNames.en} works, safe exchanges and getting in touch.` },
    advertise: { title: "Advertise", body: "Business plans and advertising for Anglesey businesses." },
  },
  auth: {
    signInTitle: "Sign in",
    signUpTitle: "Create an account",
    email: "Email address",
    password: "Password",
    passwordHint: "At least 10 characters.",
    displayName: "Display name",
    displayNameHint: "Shown on your listings and reviews. Don't use your full address.",
    locality: "Town or village",
    chooseLocality: "Choose your area",
    signInSubmit: "Sign in",
    signUpSubmit: "Create account",
    magicLink: "Email me a sign-in link instead",
    noAccount: "New here? Create an account",
    haveAccount: "Already registered? Sign in",
    checkEmail: "Check your email to confirm your address, then sign in.",
    approval: {
      before: "New accounts need our approval before they can post, message members or order anything. You can sign in and look around while you wait.",
      beforeEmail: "We'll email you a code. Type it in on the next page and your account is approved straight away.",
      after: "Check your email to confirm your address, then sign in. Your account then needs our approval, and a message on the site will tell you when you have it.",
      waiting: "Your account is waiting for approval. You can look around, but you can't post, message members or order anything yet.",
      declined: "Your account wasn't approved, so you can't post, message members or order anything.",
      declinedLink: "Read why, or reply",
      status: { waiting: "waiting for approval", declined: "not approved" },
    },
    code: {
      sent: "We've sent a code to {email}. Type it in below to finish joining.",
      needed: "You haven't finished joining yet. Type in the code we emailed to {email} when you signed up, or ask for a new one.",
      label: "Code from the email",
      submit: "Finish joining",
      wrong: "That code didn't work. Check it, or ask for a new one if it has run out.",
      tooMany: "Too many tries. Please wait five minutes, then try again.",
      missing: "No email? Look in your junk folder. If you already have an account with this address, no code is sent, so sign in instead.",
      resend: "Send me a new code",
      resent: "If that address still needs a code, a new one is on its way. Only the newest code works.",
      wait: "We can't send another code just yet. Please wait a minute and try again. If that doesn't work, try again in an hour.",
    },
    listingCode: {
      title: "One more step",
      sent: "We've emailed you a code for this listing. Type it in to publish.",
      tooSoon: "We've just sent you a code for this listing. Type it in to publish.",
      tooMany: "We can't send any more codes today. Your listing is saved as a draft, so please try again tomorrow.",
      failed: "We couldn't send the code. Your listing is saved as a draft, so please try again in a few minutes.",
      why: "New members need a code for each listing until our team has authenticated their account.",
      submit: "Publish listing",
    },
    magicLinkSent: "If that address is registered, a sign-in link is on its way.",
    invalidCredentials: "That email and password didn't match. Please try again.",
    notConfigured: "Accounts are currently unavailable.",
    signupsClosed: "Member registration is not yet open. Register your interest to be notified when it is.",
    invitation: {
      only: `Joining is by invitation while local businesses come on board. You can look around ${siteNames.en} without an account. Register your interest to be notified when it opens to everyone.`,
      invalid: "This invitation link has been used, cancelled or has run out. Please ask us for a new one.",
      forBusiness: "Your invitation for {name}",
      clock: `If you take a founding business place, your free months don't start until the day ${siteNames.en} launches to everyone.`,
    },
    signedInAs: "Signed in as {name}",
    genericError: "Something went wrong. Please try again.",
    captchaPending: "Please wait for the security check to finish, then try again.",
    emailLimit: "We are unable to send another email at present. Please try again in an hour.",
  },
  account: {
    title: "Your account",
    roles: "Roles",
    status: "Posting status",
  },
  footer: {
    monutsLink: "Mônuts website (opens in a new tab)",
    about: "The community website for the Isle of Anglesey.",
    follow: "Follow us",
    privacy: "Privacy",
    terms: "Terms",
    accessibility: "Accessibility",
    contact: "Contact",
  },
  admin: adminEn,
  market: marketEn,
  moderation: moderationEn,
  business: businessEn,
  adverts: advertsEn,
  founding: foundingEn,
  community: communityEn,
  helpNear: helpNearEn,
  history: historyEn,
  defibs: defibEn,
  liveMap: liveMapEn,
  donations: donationsEn,
  jobs: jobsEn,
  listings: listingsEn,
  visitors: visitorsEn,
  radio: radioEn,
  news: newsEn,
  travel: travelEn,
  reviews: reviewsEn,
  pass: passEn,
  app: appEn,
  photos: photosEn,
  explore: exploreEn,
  spots: spotsEn,
  welsh: welshEn,
  feedback: feedbackEn,
  legal: legalEn,
  support: supportEn,
  places: placesEn,
  bookings: bookingsEn,
  interest: {
    title: "Register your interest",
    intro: `Leave your email address to be notified when ${siteNames.en} opens. Registering does not create an account.`,
    email: "Email address",
    locality: "Your town or village",
    interestType: "I'm interested as",
    types: { resident: "A resident or visitor", business: "A business", both: "Both", organisation: "A charity or community group" },
    topics: "What would you use? (optional)",
    earlyAccess: `Invite me to try ${siteNames.en} early (private beta)`,
    marketing: `Send me occasional updates about ${siteNames.en}`,
    privacy: "I understand how my details will be used, as described above",
    privacyNote:
      `We keep your email, area, choices and the date you registered so we can tell you about ${siteNames.en}'s launch. We never share or sell them. Every email has a link to unsubscribe or delete your details.`,
    submit: "Register interest",
    sent: "Please check your email and select the link to confirm your registration. It may take a few minutes to arrive.",
    unavailable: "Registration is currently unavailable. Please try again later.",
    rateLimited: "Too many attempts. Please wait a while and try again.",
    invalid: "Please check your email address and that you've ticked the privacy box.",
    verifyTitle: "Confirming your email",
    verified: `Thank you, your email is confirmed. We'll be in touch when ${siteNames.en} opens.`,
    expired: "This link has expired. Please register again to get a new one.",
    invalidLink: "This link isn't valid, or has already been used.",
    manageTitle: "Your interest registration",
    manageIntro: "You can stop emails, or delete everything we hold about your registration.",
    unsubscribe: "Unsubscribe from emails",
    delete: "Delete my details",
    unsubscribed: "You've been unsubscribed. We won't email you again unless you register again.",
    deleted: "Your details have been deleted.",
    manageFailed: "We couldn't find a registration for this link. It may already have been deleted.",
  },
  offline: {
    title: "You're offline",
    body: "This page isn't available without a connection. Any travel times and alerts shown earlier may have changed.",
    retry: "Try again",
  },
  errors: {
    notFoundTitle: "Page not found",
    notFoundBody: "We couldn't find that page.",
    backHome: "Back to the homepage",
  },
};

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };
export type Dictionary = Widen<typeof en>;
