import { adminEn } from "./admin-en";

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
    quickAccess: "Explore",
    latestListings: "Latest Freebay and For Sale",
    latestListingsEmpty: "No listings yet. The marketplaces open after the demonstration stage.",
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
    whatsOn: { title: "What's On", body: "Shows, festivals, music, markets, sport and Welsh cultural events." },
    updates: { title: "Island Updates", body: "Curated local notices and disruption summaries with official links." },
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
