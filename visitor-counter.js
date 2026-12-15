/* ==========================================================
   R.M.B. – VISITOR COUNTER
   Private Besucherstatistik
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
    getAppCheck,
    ReCaptchaEnterpriseProvider
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js";


/* ==========================================================
   01 – FIREBASE KONFIGURATION
   ========================================================== */

const firebaseConfig = {
    apiKey: "AIzaSyAHmgPoWDOcYsdYSB-2znBGJ4T2Y_YQIxg",
    authDomain: "rmb-guestbook.firebaseapp.com",
    projectId: "rmb-guestbook",
    storageBucket: "rmb-guestbook.firebasestorage.app",
    messagingSenderId: "538747763731",
    appId: "1:538747763731:web:3acb6b34ac67ed775ed3e6"
};

const ADMIN_UID = "z3NvAch8b4fQzgucRtBfk2I4o912";

const APP_CHECK_KEY =
    "6LcJXkguAAAABiXM6tf_pVyQNUeloUH3B4srMKq";


/* ==========================================================
   02 – EINSTELLUNGEN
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
let currentPage = null;
let lastTrackedPage = null;
let anonymousLogin = null;
let queue = Promise.resolve();


/* ==========================================================
   03 – SPEICHERFUNKTIONEN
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
        // Speicher nicht verfügbar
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
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

function getBrowserId(create = true) {

    let browserId = readStorage(
        localStorage,
        STORAGE.browser
    );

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
   06 – FIREBASE INITIALISIERUNG
   ========================================================== */

async function initializeStatistics() {

    if (initialized) {
        return;
    }

    app = getApps().some(item => item.name === "[DEFAULT]")
        ? getApp()
        : initializeApp(firebaseConfig);

    try {

        getAppCheck(app);

    } catch {

        initializeAppCheck(app, {
            provider: new ReCaptchaEnterpriseProvider(
                APP_CHECK_KEY
            ),
            isTokenAutoRefreshEnabled: true
        });
    }

    auth = getAuth(app);
    db = getFirestore(app);

    await auth.authStateReady();

    initialized = true;

    onAuthStateChanged(auth, user => {

        if (user && user.uid === ADMIN_UID) {

            enqueue(async () => {
                await excludeCurrentSession();
            });
        }
    });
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

    if (!snapshot.exists()) {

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
}


/* ==========================================================
   11 – SEITENAUFRUF ERFASSEN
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

    if (lastTrackedPage === page) {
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
}


/* ==========================================================
   12 – GERÄTEINFORMATIONEN
   Nur für die Administrator-Browserverwaltung
   ========================================================== */

function detectDeviceInformation() {

    const ua = navigator.userAgent || "";

    let browser = "Unbekannt";
    let device = "Desktop";
    let operatingSystem = "Unbekannt";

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
            "Administrator-Anmeldung erforderlich."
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
            "Browser-Speicher nicht verfügbar."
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
            "Administrator-Anmeldung erforderlich."
        );
    }

    if (
        typeof browserId !== "string" ||
        !/^[a-zA-Z0-9_-]{20,100}$/.test(browserId)
    ) {
        throw new Error(
            "Ungültige Browser-Kennung."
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

    removeStorage(
        sessionStorage,
        STORAGE.session
    );

    removeStorage(
        sessionStorage,
        STORAGE.activity
    );

    lastTrackedPage = null;
}


/* ==========================================================
   17 – ÖFFENTLICHE SCHNITTSTELLE
   Für Statistikseite und Contact-Untermenü
   ========================================================== */

window.RMBStatistics = {

    trackPage,

    acceptStatistics,

    declineStatistics,

    hasConsent,

    excludeCurrentBrowser,

    removeBrowserExclusion,

    detectDeviceInformation,

    getCurrentBrowserId: () => getBrowserId(false),

    getCurrentSessionId: () => getSessionId(false),

    initialize: initializeStatistics
};


/* ==========================================================
   18 – AUTOMATISCHER START
   ========================================================== */

function startVisitorCounter() {

    currentPage = detectPage();

    if (!currentPage) {
        return;
    }

    if (hasConsent()) {
        trackPage(currentPage).catch(() => {});
    }

    window.addEventListener("hashchange", () => {

        const page = detectPage();

        if (page && page !== currentPage) {
            trackPage(page).catch(() => {});
        }
    });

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
   END OF VISITOR COUNTER
   ========================================================== */
