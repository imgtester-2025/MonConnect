import { communityEn } from "./community-en";
import { newsEn } from "./news-en";
import { travelEn } from "./travel-en";
import { reviewsEn } from "./reviews-en";
import { appEn } from "./app-en";
import { supportEn } from "./support-en";
import { passEn } from "./pass-en";
import { photosEn } from "./photos-en";
import { placesEn } from "./places-en";
import { marketEn } from "./market-en";
import { adminEn } from "./admin-en";
import { businessEn } from "./business-en";

// English interface wording. Welsh lives in cy.ts and must define every key here
// (enforced by the type below and by the i18n test). Admin-edited overrides from the
// translations table take precedence at runtime once the admin centre ships.
export const en = {
  meta: {
    siteName: "Môn Connect",
    tagline: "Travel, local life and community classifieds for Anglesey",
    description:
      "Live travel, places to eat and visit, what's on, Freebay, For Sale and local businesses for the Isle of Anglesey, in English and Welsh.",
  },
  nav: {
    home: "Home",
    travel: "Travel",
    eatDrink: "Eat & Drink",
    places: "Places to Visit",
    freebay: "Freebay",
    forSale: "For Sale",
    businesses: "Businesses",
    communities: "Communities",
    whatsOn: "What's On",
    updates: "Island Updates",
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
  search: {
    label: "Search Anglesey",
    placeholder: "Search places, listings, events, businesses…",
    submit: "Search",
    resultsFor: "Results for “{query}”",
    noQuery: "Type a place name, item, event or business to search. Welsh and English place names both work.",
    unavailable: "Search across listings, places and businesses opens as each section goes live.",
    matchingLocalities: "Matching places",
  },
  language: {
    switchTo: "Cymraeg",
    switchLabel: "Newid i'r Gymraeg",
    current: "English",
  },
  demo: {
    banner: "Demonstration site: Môn Connect is not live yet. Example content is marked Demo and is fictional.",
    learnMore: "What this means",
    badge: "Demo",
  },
  status: {
    notConnected: "Not connected yet",
    comingInPhase: "Coming in build phase {phase}",
    unavailable: "Unavailable",
    noDataYet: "Nothing here yet",
    lastUpdated: "Last updated {time}",
    maintenance: "Môn Connect is undergoing maintenance. Some features may be unavailable.",
  },
  home: {
    heroTitle: "Everything Anglesey, in one place",
    heroBody:
      "Travel updates, places to eat and visit, events, free and for-sale items, and trusted local businesses, in English and Welsh.",
    alertsTitle: "Weather, roads and bridges",
    alertsEmpty:
      "Live weather warnings and road and bridge alerts will appear here once official feeds are connected. We won't show alerts we can't source.",
    slideshow: "Photos of Anglesey",
    slideOf: "{n} of {total}",
    slidePrevious: "Previous photo",
    slideNext: "Next photo",
    slidePause: "Pause the photos",
    slidePlay: "Play the photos",
    outTitle: "Out and about",
    outBody: "See it, eat it, get there. Whether you've lived here all your life or just crossed the bridge.",
    ideasTitle: "Where shall we go today?",
    ideasBody: "Pick a mood and we'll show you what's on the island.",
    ideasAll: "All places to visit",
    lifeTitle: "Island life",
    lifeBody: "Swap it, sell it, find a plumber, or see what's going on down the road.",
    communitiesTitle: "Find your patch",
    communitiesBody: "Every community has its own page, with local services, buses and councillors.",
    communitiesAll: "All communities",
    photoCredits: "Photos",
    latestListings: "Latest Freebay and For Sale",
    latestListingsEmpty: "No listings yet. Be the first to post one.",
    featuredEvents: "What's on soon",
    featuredEventsEmpty: "No events listed yet.",
    registerInterestTitle: "Help build Môn Connect",
    registerInterestBody:
      "Register your interest to hear when Môn Connect opens, or to claim a free founding listing for your business.",
    registerInterestCta: "Register interest",
  },
  modules: {
    travel: { title: "Travel", body: "Buses, trains, ferries, roads, bridges, parking and EV charging across Anglesey and to Bangor." },
    eatDrink: { title: "Eat & Drink", body: "Restaurants, pubs, cafés, takeaways and more across the island." },
    places: { title: "Places to Visit", body: "Beaches, castles, walks, nature reserves and rainy-day ideas." },
    freebay: { title: "Freebay", body: "Give away and collect free items locally." },
    forSale: { title: "For Sale", body: "Buy and sell locally. Payment is arranged privately between members." },
    businesses: { title: "Businesses", body: "Trades, services and shops on Anglesey and serving the island." },
    communities: { title: "Communities", body: "Your nearest surgery, pharmacy, police team, buses and councillors, for every community on the island." },
    whatsOn: { title: "What's On", body: "Shows, festivals, music, markets, sport and Welsh cultural events." },
    updates: { title: "Island Updates", body: "Notices, official weather warnings and local news headlines, each with its source." },
    help: { title: "Help", body: "How Môn Connect works, safe exchanges and getting in touch." },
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
    acceptTerms: "I agree to the terms of use and privacy notice",
    signInSubmit: "Sign in",
    signUpSubmit: "Create account",
    magicLink: "Email me a sign-in link instead",
    noAccount: "New here? Create an account",
    haveAccount: "Already registered? Sign in",
    checkEmail: "Check your email to confirm your address, then sign in.",
    magicLinkSent: "If that address is registered, a sign-in link is on its way.",
    invalidCredentials: "That email and password didn't match. Please try again.",
    notConfigured: "Accounts aren't switched on in this environment yet.",
    signupsClosedDemo:
      "Member accounts open after the demonstration stage. Register your interest and we'll let you know when you can join.",
    signedInAs: "Signed in as {name}",
    genericError: "Something went wrong. Please try again.",
  },
  account: {
    title: "Your account",
    roles: "Roles",
    status: "Posting status",
  },
  footer: {
    about: "Môn Connect is a working name for a community platform for the Isle of Anglesey.",
    privacy: "Privacy",
    terms: "Terms",
    accessibility: "Accessibility",
    contact: "Contact",
    translationNote: "Welsh wording is awaiting review by a fluent Welsh speaker.",
  },
  aboutDemo: {
    title: "About this demonstration",
    intro:
      "Môn Connect is being built for the Isle of Anglesey. This site is an early demonstration so residents, organisations and businesses can see where it's heading and help shape it.",
    pointsTitle: "What you should know",
    point1: "The platform isn't live. You can't buy, sell, message real people or leave public reviews here.",
    point2: "Example members, listings, businesses, reviews and adverts are fictional and marked Demo. Fictional reviews never use the names of real businesses.",
    point3: "Real place names and official travel information may appear where we have permission, always with their source and when they were last updated.",
    point4: "Nothing you try in the demonstration is carried into the live service, except a genuine interest registration you choose to make.",
    cta: "Register your interest",
  },
  admin: adminEn,
  market: marketEn,
  business: businessEn,
  community: communityEn,
  news: newsEn,
  travel: travelEn,
  reviews: reviewsEn,
  pass: passEn,
  app: appEn,
  photos: photosEn,
  support: supportEn,
  places: placesEn,
  interest: {
    title: "Register your interest",
    intro:
      "Môn Connect isn't live yet. Leave your email and we'll tell you when it opens. Registering doesn't create an account.",
    email: "Email address",
    locality: "Your town or village",
    interestType: "I'm interested as",
    types: { resident: "A resident or visitor", business: "A business", both: "Both", organisation: "A charity or community group" },
    topics: "What would you use? (optional)",
    earlyAccess: "Invite me to try Môn Connect early (private beta)",
    marketing: "Send me occasional updates about Môn Connect",
    privacy: "I understand how my details will be used, as described above",
    privacyNote:
      "We keep your email, area, choices and the date you registered so we can tell you about Môn Connect's launch. We never share or sell them. Every email has a link to unsubscribe or delete your details.",
    submit: "Register interest",
    sent: "Nearly done: check your email and click the link to confirm. It may take a few minutes to arrive.",
    unavailable:
      "Sign-ups open as soon as our email service is connected. Please check back soon.",
    rateLimited: "Too many attempts. Please wait a while and try again.",
    invalid: "Please check your email address and that you've ticked the privacy box.",
    verifyTitle: "Confirming your email",
    verified: "Thank you, your email is confirmed. We'll be in touch when Môn Connect opens.",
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
    body: "This page isn't available without a connection. Anything shown from earlier is not current: travel times and alerts in particular may have changed.",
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
