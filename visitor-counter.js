/* ==========================================================
   R.M.B. – BESUCHERERFASSUNG
   Datei: visitor-counter.js
   ========================================================== */

import {
    initializeApp,
    getApps,
    getApp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";

import {
    getAuth,
    onAuthStateChanged,
    signInAnonymously
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

import {
    getFirestore,
    doc,
    getDoc,
    setDoc,
    deleteDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";

import {
    initializeAppCheck,
    ReCaptchaEnterpriseProvider
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js";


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

const APP_CHECK_KEY =
    "6LcJXkguAAAABiXM6tf_pVyQNUeloUH3B4srMKq";


/* ==========================================================
   02 – GRUNDEINSTELLUNGEN
   ========================================================== */

const STORAGE = {

    browser: "rmb_statistics_browser_id",

    session: "rmb_statistics_session_id",

    activity: "rmb_statistics_last_activity",

    consent: "rmb_statistics_consent"

};

const COLLECTIONS = {

    views: "statisticsPageViews",

    browsers: "statisticsExcludedBrowsers",

    sessions: "statisticsExcludedSessions"

};

const SESSION_TIMEOUT = 30 * 60 * 1000;

const VALID_PAGES = [

    "home",

    "music",

    "upcoming",

    "about",

    "social",

    "guestbook"

];

let app;
let auth;
let db;

let initialized = false;
let initializationPromise = null;

let currentPage = null;
let lastTrackedPage = null;
let lastTrackedSession = null;

let anonymousLogin = null;
let previousUserWasAdmin = false;

let queue = Promise.resolve();


/* ==========================================================
   03 – BROWSERSPEICHER
   ========================================================== */

function readStorage(storage, key) {

    try {

        return storage.getItem(key);

    } catch {

        return null;

    }

}


function writeStorage(storage, key, value) {

    try {

        storage.setItem(key, value);

        return true;

    } catch {

        return false;

    }

}


function removeStorage(storage, key) {

    try {

        storage.removeItem(key);

    } catch {

        // Browserspeicher nicht verfügbar.

    }

}


function hasConsent() {

    return readStorage(

        localStorage,

        STORAGE.consent

    ) === "accepted";

}


/* ==========================================================
   04 – EINDEUTIGE KENNUNGEN
   ========================================================== */

function createId() {

    const bytes = new Uint8Array(24);

    crypto.getRandomValues(bytes);

    return Array.from(bytes)

        .map(byte =>

            byte.toString(16).padStart(2, "0")

        )

        .join("");

}


function validId(value) {

    return typeof value === "string" &&

        /^[a-zA-Z0-9_-]{20,100}$/.test(value);

}


function getBrowserId(create = true) {

    let browserId = readStorage(

        localStorage,

        STORAGE.browser

    );

    if (!validId(browserId)) {

        browserId = null;

    }

    if (!browserId && create) {

        browserId = createId();

        const saved = writeStorage(

            localStorage,

            STORAGE.browser,

            browserId

        );

        if (!saved) {

            return null;

        }

    }

    return browserId;

}


function getSessionId(create = true) {

    let sessionId = readStorage(

        sessionStorage,

        STORAGE.session

    );

    if (!validId(sessionId)) {

        sessionId = null;

    }

    const lastActivity = Number(

        readStorage(

            sessionStorage,

            STORAGE.activity

        ) || 0

    );

    const now = Date.now();

    if (

        create &&

        (

            !sessionId ||

            !Number.isFinite(lastActivity) ||

            now - lastActivity > SESSION_TIMEOUT

        )

    ) {

        sessionId = createId();

        const saved = writeStorage(

            sessionStorage,

            STORAGE.session,

            sessionId

        );

        if (!saved) {

            return null;

        }

    }

    if (sessionId && create) {

        writeStorage(

            sessionStorage,

            STORAGE.activity,

            String(now)

        );

    }

    return sessionId;

}


function resetSession() {

    removeStorage(

        sessionStorage,

        STORAGE.session

    );

    removeStorage(

        sessionStorage,

        STORAGE.activity

    );

    lastTrackedPage = null;

    lastTrackedSession = null;

}


/* ==========================================================
   05 – SEITENERKENNUNG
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
   06 – FIREBASE INITIALISIEREN
   ========================================================== */

async function initializeStatistics() {

    if (initialized) {

        return;

    }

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


        /* ==================================================
           APP CHECK

           Eine bereits vorhandene Initialisierung wird
           übernommen. Die nicht verfügbare Funktion
           getAppCheck wird nicht mehr verwendet.
           ================================================== */

        try {

            initializeAppCheck(app, {

                provider:

                    new ReCaptchaEnterpriseProvider(

                        APP_CHECK_KEY

                    ),

                isTokenAutoRefreshEnabled: true

            });

        } catch (error) {

            if (

                error?.code !==

                "appCheck/already-initialized"

            ) {

                throw error;

            }

        }


        auth = getAuth(app);

        db = getFirestore(app);

        await auth.authStateReady();

        previousUserWasAdmin = isAdmin();

        initialized = true;


        /* Administratoranmeldung überwachen. */

        onAuthStateChanged(auth, user => {

            const admin = Boolean(

                user && user.uid === ADMIN_UID

            );

            if (admin) {

                enqueue(async () => {

                    await excludeCurrentSession();

                }).catch(() => {});

            }

            if (previousUserWasAdmin && !admin) {

                resetSession();

            }

            previousUserWasAdmin = admin;

        });

    })();

    try {

        await initializationPromise;

    } catch (error) {

        initialized = false;

        throw error;

    } finally {

        initializationPromise = null;

    }

}


/* ==========================================================
   07 – ADMINISTRATOR ERKENNEN
   ========================================================== */

function isAdmin() {

    return Boolean(

        auth &&

        auth.currentUser &&

        auth.currentUser.uid === ADMIN_UID

    );

}


/* ==========================================================
   08 – ANONYME AUTHENTIFIZIERUNG
   ========================================================== */

async function getVisitorUser() {

    if (auth.currentUser) {

        return auth.currentUser;

    }

    if (!anonymousLogin) {

        anonymousLogin = signInAnonymously(auth)

            .then(result => result.user)

            .finally(() => {

                anonymousLogin = null;

            });

    }

    return anonymousLogin;

}


/* ==========================================================
   09 – BROWSER-AUSSCHLUSS PRÜFEN
   ========================================================== */

async function isBrowserExcluded(browserId) {

    if (!browserId) {

        return false;

    }

    const reference = doc(

        db,

        COLLECTIONS.browsers,

        browserId

    );

    const snapshot = await getDoc(reference);

    return snapshot.exists();

}


/* ==========================================================
   10 – ADMINISTRATOR-SITZUNG AUSSCHLIESSEN
   ========================================================== */

async function excludeCurrentSession() {

    if (!isAdmin()) {

        return;

    }

    const sessionId = getSessionId(false);

    if (!sessionId) {

        return;

    }

    const reference = doc(

        db,

        COLLECTIONS.sessions,

        sessionId

    );

    const snapshot = await getDoc(reference);

    if (snapshot.exists()) {

        return;

    }

    try {

        await setDoc(reference, {

            excludedAt: serverTimestamp()

        });

    } catch (error) {

        const check = await getDoc(reference);

        if (!check.exists()) {

            throw error;

        }

    }

}


/* ==========================================================
   11 – SEITENAUFRUFE ERFASSEN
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

        await excludeCurrentSession();

        return;

    }

    const user = await getVisitorUser();

    if (

        !user ||

        user.uid === ADMIN_UID ||

        isAdmin() ||

        !hasConsent()

    ) {

        return;

    }

    const browserId = getBrowserId();

    const sessionId = getSessionId();

    if (!browserId || !sessionId) {

        return;

    }

    if (

        lastTrackedPage === page &&

        lastTrackedSession === sessionId

    ) {

        return;

    }

    if (await isBrowserExcluded(browserId)) {

        return;

    }

    if (

        isAdmin() ||

        !hasConsent() ||

        auth.currentUser?.uid !== user.uid

    ) {

        return;

    }

    const viewId = createId();

    const reference = doc(

        db,

        COLLECTIONS.views,

        viewId

    );

    await setDoc(reference, {

        browserId: browserId,

        sessionId: sessionId,

        visitorUid: user.uid,

        page: page,

        createdAt: serverTimestamp()

    });

    lastTrackedPage = page;

    lastTrackedSession = sessionId;

}


/* ==========================================================
   12 – GERÄTEINFORMATIONEN

   Ausschließlich für die Verwaltung eigener Browser.
   ========================================================== */

function detectDeviceInformation() {

    const ua = navigator.userAgent || "";

    let browser = "Unbekannt";

    let device = "Computer";

    let operatingSystem = "Unbekannt";


    /* Browser erkennen. */

    if (/Edg|EdgiOS|EdgA/i.test(ua)) {

        browser = "Microsoft Edge";

    } else if (/OPR|Opera/i.test(ua)) {

        browser = "Opera";

    } else if (/Firefox|FxiOS/i.test(ua)) {

        browser = "Firefox";

    } else if (/Chrome|CriOS/i.test(ua)) {

        browser = "Chrome";

    } else if (/Safari/i.test(ua)) {

        browser = "Safari";

    }


    /* Gerät und Betriebssystem erkennen. */

    if (

        /iPad/i.test(ua) ||

        (

            navigator.platform === "MacIntel" &&

            navigator.maxTouchPoints > 1

        )

    ) {

        device = "iPad";

        operatingSystem = "iPadOS";

    } else if (/iPhone/i.test(ua)) {

        device = "iPhone";

        operatingSystem = "iOS";

    } else if (/Android/i.test(ua)) {

        device = /Mobile/i.test(ua)

            ? "Smartphone"

            : "Tablet";

        operatingSystem = "Android";

    } else if (/Windows/i.test(ua)) {

        operatingSystem = "Windows";

    } else if (/Macintosh|Mac OS/i.test(ua)) {

        operatingSystem = "macOS";

    } else if (/CrOS/i.test(ua)) {

        operatingSystem = "ChromeOS";

    } else if (/Linux/i.test(ua)) {

        operatingSystem = "Linux";

    }

    return {

        browser,

        device,

        operatingSystem

    };

}


/* ==========================================================
   13 – EIGENEN BROWSER DAUERHAFT AUSSCHLIESSEN
   ========================================================== */

async function excludeCurrentBrowser(label) {

    await initializeStatistics();

    if (!isAdmin()) {

        throw new Error(

            "Administratoranmeldung erforderlich."

        );

    }

    const browserLabel = String(label || "")

        .trim()

        .slice(0, 100);

    if (!browserLabel) {

        throw new Error(

            "Bitte eine Gerätebezeichnung eingeben."

        );

    }

    const browserId = getBrowserId();

    if (!browserId) {

        throw new Error(

            "Der Browserspeicher ist nicht verfügbar."

        );

    }

    const information = detectDeviceInformation();

    await setDoc(

        doc(

            db,

            COLLECTIONS.browsers,

            browserId

        ),

        {

            label: browserLabel,

            browser: information.browser,

            device: information.device,

            operatingSystem:

                information.operatingSystem,

            excludedAt: serverTimestamp()

        }

    );

    await excludeCurrentSession();

    return browserId;

}


/* ==========================================================
   14 – BROWSER-AUSSCHLUSS AUFHEBEN
   ========================================================== */

async function removeBrowserExclusion(browserId) {

    await initializeStatistics();

    if (!isAdmin()) {

        throw new Error(

            "Administratoranmeldung erforderlich."

        );

    }

    if (!validId(browserId)) {

        throw new Error(

            "Ungültige Browserkennung."

        );

    }

    await deleteDoc(

        doc(

            db,

            COLLECTIONS.browsers,

            browserId

        )

    );

}


/* ==========================================================
   15 – WARTESCHLANGE
   ========================================================== */

function enqueue(task) {

    const result = queue.then(task);

    queue = result.catch(error => {

        console.warn(

            "R.M.B. Besucherstatistik: Technischer Fehler.",

            error

        );

    });

    return result;

}


function trackPage(page) {

    if (!VALID_PAGES.includes(page)) {

        return Promise.resolve();

    }

    currentPage = page;

    return enqueue(

        () => recordPageView(page)

    );

}


/* ==========================================================
   16 – DATENSCHUTZ UND EINWILLIGUNG
   ========================================================== */

function acceptStatistics() {

    const saved = writeStorage(

        localStorage,

        STORAGE.consent,

        "accepted"

    );

    if (!saved) {

        return Promise.resolve();

    }

    lastTrackedPage = null;

    lastTrackedSession = null;

    const page = currentPage || detectPage();

    if (page) {

        return trackPage(page);

    }

    return Promise.resolve();

}


function declineStatistics() {

    writeStorage(

        localStorage,

        STORAGE.consent,

        "declined"

    );

    removeStorage(

        localStorage,

        STORAGE.browser

    );

    resetSession();

}


/* ==========================================================
   17 – DEUTSCHE FEHLERMELDUNGEN
   ========================================================== */

function getGermanErrorMessage(error) {

    switch (error?.code) {

        case "permission-denied":

            return "Der Zugriff auf die Daten wurde verweigert.";

        case "unavailable":

            return "Die Datenbank ist momentan nicht erreichbar.";

        case "resource-exhausted":

            return "Das verfügbare Firebase-Kontingent ist erschöpft.";

        case "auth/network-request-failed":

            return "Die Verbindung zur Anmeldung ist fehlgeschlagen.";

        case "auth/operation-not-allowed":

            return "Die erforderliche Anmeldemethode ist nicht aktiviert.";

        case "auth/too-many-requests":

            return "Zu viele Anfragen. Bitte versuche es später erneut.";

        case "auth/user-disabled":

            return "Dieses Benutzerkonto wurde deaktiviert.";

        case "auth/invalid-credential":

            return "Die Anmeldedaten sind ungültig.";

        case "appCheck/recaptcha-error":

            return "Die Sicherheitsprüfung konnte nicht abgeschlossen werden.";

        case "appCheck/fetch-network-error":

            return "Die Verbindung zur Sicherheitsprüfung ist fehlgeschlagen.";

        default:

            return "Ein technischer Fehler ist aufgetreten.";

    }

}


/* ==========================================================
   18 – SCHNITTSTELLE ZUR STATISTIKSEITE
   ========================================================== */

window.RMBStatistics = {

    trackPage,

    acceptStatistics,

    declineStatistics,

    hasConsent,

    excludeCurrentBrowser,

    removeBrowserExclusion,

    detectDeviceInformation,

    getGermanErrorMessage,

    getCurrentBrowserId:

        () => getBrowserId(false),

    getCurrentSessionId:

        () => getSessionId(false),

    initialize:

        initializeStatistics

};


/* ==========================================================
   19 – AUTOMATISCHER START
   ========================================================== */

function startVisitorCounter() {

    currentPage = detectPage();


    /*

       Statistikseite, Musik-Testseite und alle
       sonstigen Verwaltungsseiten werden nicht gezählt.

    */

    if (!currentPage) {

        return;

    }


    /* Erfassung ausschließlich nach Einwilligung. */

    if (hasConsent()) {

        trackPage(currentPage).catch(() => {});

    }


    /* Wechsel zwischen Kontakt und Gästebuch erkennen. */

    window.addEventListener("hashchange", () => {

        const page = detectPage();

        if (page && page !== currentPage) {

            trackPage(page).catch(() => {});

        }

    });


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
   20 – START NACH VOLLSTÄNDIGEM LADEN

   Dadurch erhält das bestehende Gästebuch Vorrang
   bei seiner Firebase-Initialisierung.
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
