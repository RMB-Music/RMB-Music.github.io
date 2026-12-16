/* ==========================================================
   R.M.B. – BESUCHERERFASSUNG
   Datei: visitor-counter.js
   Cloudflare Worker + Firebase Administratoranmeldung
   ========================================================== */

import {
    initializeApp,
    getApps,
    getApp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";

import {
    getAuth,
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";


/* ==========================================================
   01 – FIREBASE-KONFIGURATION
   ========================================================== */

const firebaseConfig = {
    apiKey: "AIzaSyAHmgPoWDOcYsdYSB-2znBGJ4T2Y_YQIxg",
    authDomain: "rmb-guestbook.firebaseapp.com",
    projectId: "rmb-guestbook",
    storageBucket: "rmb-guestbook.firebasestorage.app",
    messagingSenderId: "538747763731",
    appId: "1:538747763731:web:3acb6b34ac67ed775ed3e6"
};

const ADMIN_UID =
    "z3NvAch8b4fQzgucRtBfk2I4o912";


/* ==========================================================
   02 – CLOUDFLARE-KONFIGURATION
   ========================================================== */

const WORKER_URL =
    "https://rmb-statistics.bcsnake2.workers.dev";

const VALID_PAGES = [
    "home",
    "music",
    "upcoming",
    "about",
    "social",
    "guestbook"
];

const CONSENT_KEY =
    "rmb_statistics_consent";

let app;
let auth;

let initializationPromise = null;
let currentPage = null;
let lastTrackedPage = null;

let queue = Promise.resolve();


/* ==========================================================
   03 – DATENSCHUTZ
   ========================================================== */

function hasConsent() {

    try {

        return localStorage.getItem(
            CONSENT_KEY
        ) === "accepted";

    } catch {

        return false;

    }

}


function acceptStatistics() {

    try {

        localStorage.setItem(
            CONSENT_KEY,
            "accepted"
        );

    } catch {

        return Promise.resolve();

    }

    lastTrackedPage = null;

    const page = currentPage || detectPage();

    return page
        ? trackPage(page)
        : Promise.resolve();

}


function declineStatistics() {

    try {

        localStorage.setItem(
            CONSENT_KEY,
            "declined"
        );

    } catch {

        // Browserspeicher nicht verfügbar.

    }

    lastTrackedPage = null;

}


/* ==========================================================
   04 – SEITENERKENNUNG
   ========================================================== */

function detectPage() {

    const filename = window.location.pathname
        .split("/")
        .pop()
        .toLowerCase();

    switch (filename) {

        case "":
        case "index.html":
            return "home";

        case "music.html":
            return "music";

        case "upcoming.html":
            return "upcoming";

        case "about.html":
            return "about";

        case "contact.html":

            return window.location.hash.toLowerCase()
                === "#guestbook"
                ? "guestbook"
                : "social";

        default:
            return null;

    }

}


/* ==========================================================
   05 – FIREBASE-ANMELDUNG INITIALISIEREN
   ========================================================== */

async function initializeStatistics() {

    if (initializationPromise) {

        return initializationPromise;

    }

    initializationPromise = (async () => {

        const existingApp = getApps().some(
            item => item.name === "[DEFAULT]"
        );

        app = existingApp
            ? getApp()
            : initializeApp(firebaseConfig);

        auth = getAuth(app);

        await auth.authStateReady();

        onAuthStateChanged(auth, user => {

            if (user?.uid === ADMIN_UID) {

                lastTrackedPage = null;

            }

        });

    })();

    try {

        await initializationPromise;

    } catch (error) {

        initializationPromise = null;

        throw error;

    }

}


/* ==========================================================
   06 – ADMINISTRATOR ERKENNEN
   ========================================================== */

function isAdmin() {

    return Boolean(
        auth?.currentUser?.uid === ADMIN_UID
    );

}


/* ==========================================================
   07 – ANMELDETOKEN ABRUFEN
   ========================================================== */

async function getAdminToken() {

    await initializeStatistics();

    if (!isAdmin()) {

        throw new Error(
            "Administratoranmeldung erforderlich."
        );

    }

    return auth.currentUser.getIdToken();

}


/* ==========================================================
   08 – SEITENAUFRUF AN CLOUDFLARE SENDEN
   ========================================================== */

async function recordPageView(page) {

    if (!VALID_PAGES.includes(page)) {

        return;

    }

    if (!hasConsent()) {

        return;

    }

    await initializeStatistics();

    if (isAdmin()) {

        return;

    }

    if (lastTrackedPage === page) {

        return;

    }

    if (!hasConsent()) {

        return;

    }

    const result = await fetch(
        WORKER_URL + "/visit",
        {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            credentials: "omit",

            cache: "no-store",

            body: JSON.stringify({
                page: page
            })
        }
    );

    if (!result.ok) {

        throw new Error(
            "Besucherzählung fehlgeschlagen: HTTP "
            + result.status
        );

    }

    lastTrackedPage = page;

}


/* ==========================================================
   09 – WARTESCHLANGE
   ========================================================== */

function enqueue(task) {

    const result = queue.then(task);

    queue = result.catch(error => {

        console.warn(
            "R.M.B. Besucherstatistik:",
            error
        );

    });

    return result;

}


function trackPage(page) {

    if (!VALID_PAGES.includes(page)) {

        return Promise.resolve();

    }

    if (!detectPage()) {

        return Promise.resolve();

    }

    currentPage = page;

    return enqueue(
        () => recordPageView(page)
    );

}


/* ==========================================================
   10 – GESCHÜTZTE STATISTIK ABRUFEN
   ========================================================== */

async function readStatistics() {

    const token = await getAdminToken();

    const result = await fetch(
        WORKER_URL + "/statistics",
        {
            method: "GET",

            headers: {
                "Authorization": "Bearer " + token,
                "Accept": "application/json"
            },

            credentials: "omit",

            cache: "no-store"
        }
    );

    if (result.status === 401) {

        throw new Error(
            "Die Administratoranmeldung ist ungültig."
        );

    }

    if (result.status === 403) {

        throw new Error(
            "Der Zugriff auf die Statistik wurde verweigert."
        );

    }

    if (!result.ok) {

        throw new Error(
            "Die Statistik konnte nicht geladen werden."
        );

    }

    return result.json();

}


/* ==========================================================
   11 – DEUTSCHE FEHLERMELDUNGEN
   ========================================================== */

function getGermanErrorMessage(error) {

    switch (error?.code) {

        case "auth/network-request-failed":

            return "Die Verbindung zur Anmeldung ist fehlgeschlagen.";

        case "auth/too-many-requests":

            return "Zu viele Anfragen. Bitte versuche es später erneut.";

        case "auth/user-disabled":

            return "Dieses Benutzerkonto wurde deaktiviert.";

        case "auth/invalid-credential":

            return "Die Anmeldedaten sind ungültig.";

        default:

            return error?.message ||
                "Ein technischer Fehler ist aufgetreten.";

    }

}


/* ==========================================================
   12 – SCHNITTSTELLE ZUR STATISTIKSEITE
   ========================================================== */

window.RMBStatistics = {

    initialize: initializeStatistics,

    trackPage,

    readStatistics,

    getAdminToken,

    isAdmin,

    hasConsent,

    acceptStatistics,

    declineStatistics,

    getGermanErrorMessage

};


/* ==========================================================
   13 – AUTOMATISCHER START
   ========================================================== */

function startVisitorCounter() {

    currentPage = detectPage();

    /*
       Verwaltungsseiten und Testseiten
       werden grundsätzlich nicht gezählt.
    */

    if (!currentPage) {

        return;

    }

    if (hasConsent()) {

        trackPage(currentPage).catch(() => {});

    }


    /* Wechsel zwischen Kontakt und Gästebuch. */

    window.addEventListener(
        "hashchange",
        () => {

            const page = detectPage();

            if (page && page !== currentPage) {

                trackPage(page).catch(() => {});

            }

        }
    );


    /* Interne Navigation innerhalb der Kontaktseite. */

    window.addEventListener(
        "rmb:statistics:page",
        event => {

            const page = event.detail?.page;

            if (VALID_PAGES.includes(page)) {

                trackPage(page).catch(() => {});

            }

        }
    );

}


/* ==========================================================
   14 – START NACH VOLLSTÄNDIGEM LADEN
   ========================================================== */

if (document.readyState === "complete") {

    startVisitorCounter();

} else {

    window.addEventListener(
        "load",
        startVisitorCounter,
        { once: true }
    );

}


/* ==========================================================
   R.M.B. – INDEPENDENT ELECTRONIC MUSIC
   ENDE DER BESUCHERERFASSUNG
   ========================================================== */
