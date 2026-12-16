/* ==========================================================
   R.M.B. – BESUCHERERFASSUNG
   Datei: visitor-counter.js
   Cloudflare Worker + Firebase Administratoranmeldung
   Dauerhafter Ausschluss eigener Browser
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

const EXCLUSION_STORAGE_KEY =
    "rmbStatisticsExcludedBrowser";

let app;
let auth;

let initializationPromise = null;
let currentPage = null;
let lastTrackedPage = null;

let queue = Promise.resolve();


/* ==========================================================
   03 – SEITENERKENNUNG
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
   04 – FIREBASE-ANMELDUNG INITIALISIEREN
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
   05 – ADMINISTRATOR ERKENNEN
   ========================================================== */

function isAdmin() {

    return Boolean(
        auth?.currentUser?.uid === ADMIN_UID
    );

}


/* ==========================================================
   06 – ADMINISTRATOR-ANMELDETOKEN ABRUFEN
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
   07 – LOKALE BROWSER-AUSSCHLUSSKENNUNG

   Eine dauerhafte Kennung wird ausschließlich
   für ausdrücklich ausgeschlossene Browser
   des Administrators gespeichert.

   Normale Besucher erhalten keine dauerhafte
   Statistikkennung.
   ========================================================== */

function getBrowserExclusion() {

    try {

        const stored = localStorage.getItem(
            EXCLUSION_STORAGE_KEY
        );

        if (!stored) {

            return null;

        }

        const data = JSON.parse(stored);

        if (

            typeof data?.id !== "string" ||

            typeof data?.token !== "string" ||

            !/^[a-f0-9]{64}$/.test(data.token) ||

            !data.id ||

            data.id.length > 128

        ) {

            return null;

        }

        return {

            id: data.id,

            token: data.token

        };

    } catch {

        return null;

    }

}


function saveBrowserExclusion(id, token) {

    if (

        typeof id !== "string" ||

        !id ||

        id.length > 128 ||

        typeof token !== "string" ||

        !/^[a-f0-9]{64}$/.test(token)

    ) {

        throw new Error(
            "Ungültige Browser-Ausschlusskennung."
        );

    }

    try {

        localStorage.setItem(

            EXCLUSION_STORAGE_KEY,

            JSON.stringify({

                id,

                token

            })

        );

    } catch {

        throw new Error(

            "Der Browser erlaubt keine dauerhafte " +
            "Speicherung der Ausschlusskennung."

        );

    }

    lastTrackedPage = null;

}


function clearBrowserExclusion() {

    try {

        localStorage.removeItem(
            EXCLUSION_STORAGE_KEY
        );

    } catch {

        throw new Error(

            "Die lokale Ausschlusskennung konnte " +
            "nicht entfernt werden."

        );

    }

    lastTrackedPage = null;

}


function getCurrentExcludedBrowserId() {

    return getBrowserExclusion()?.id || null;

}


function hasLocalBrowserExclusion() {

    return Boolean(
        getBrowserExclusion()
    );

}


/* ==========================================================
   08 – BROWSER UND GERÄT LOKAL ERKENNEN

   Die Geräteinformationen werden ausschließlich
   bei der Verwaltung eigener Browser verwendet.
   ========================================================== */

function getBrowserInformation() {

    const ua = navigator.userAgent || "";

    let browser = "Unbekannt";
    let device = "Computer";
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

    } else if (/CrOS/i.test(ua)) {

        operatingSystem = "ChromeOS";

    } else if (/Linux/i.test(ua)) {

        operatingSystem = "Linux";

    }

    return {

        browser,

        device,

        operatingSystem,

        label: `${device} · ${browser} · ${operatingSystem}`

    };

}


/* ==========================================================
   09 – GESCHÜTZTE CLOUDFLARE-ANFRAGEN
   ========================================================== */

async function adminRequest(

    path,

    method = "GET",

    body = null

) {

    const token = await getAdminToken();

    const headers = {

        "Authorization": "Bearer " + token,

        "Accept": "application/json"

    };

    const options = {

        method,

        headers,

        credentials: "omit",

        cache: "no-store",

        referrerPolicy: "no-referrer"

    };

    if (body !== null) {

        headers["Content-Type"] = "application/json";

        options.body = JSON.stringify(body);

    }

    const result = await fetch(

        WORKER_URL + path,

        options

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

    let data;

    try {

        data = await result.json();

    } catch {

        throw new Error(

            "Der Statistikserver hat eine ungültige Antwort geliefert."

        );

    }

    if (!result.ok || data?.success !== true) {

        throw new Error(

            data?.message ||

            "Die Anfrage konnte nicht ausgeführt werden."

        );

    }

    return data;

}


/* ==========================================================
   10 – AUSGESCHLOSSENE BROWSER ABRUFEN

   Ausschließlich für den Administrator.
   ========================================================== */

async function readExcludedBrowsers() {

    const data = await adminRequest(

        "/excluded-browsers"

    );

    if (!Array.isArray(data.browsers)) {

        throw new Error(

            "Die Browserliste hat ein ungültiges Format."

        );

    }

    const currentExclusion = getBrowserExclusion();

    if (currentExclusion) {

        const stillExcluded = data.browsers.some(

            browser => browser.id === currentExclusion.id

        );

        if (!stillExcluded) {

            clearBrowserExclusion();

        }

    }

    const currentId = getCurrentExcludedBrowserId();

    return data.browsers.map(browser => ({

        ...browser,

        current: browser.id === currentId

    }));

}


/* ==========================================================
   11 – AKTUELLEN BROWSER DAUERHAFT AUSSCHLIESSEN
   ========================================================== */

async function excludeCurrentBrowser(customName = "") {

    await initializeStatistics();

    if (!isAdmin()) {

        throw new Error(

            "Administratoranmeldung erforderlich."

        );

    }

    const info = getBrowserInformation();

    const name = String(customName || "")

        .trim()

        .slice(0, 100) || info.label;

    const current = getBrowserExclusion();


    /* Prüfen, ob bereits ein gültiger Ausschluss besteht. */

    if (current) {

        const browsers = await readExcludedBrowsers();

        const existing = browsers.find(

            browser => browser.id === current.id

        );

        if (existing) {

            return {

                success: true,

                alreadyExcluded: true,

                browser: existing

            };

        }

    }


    /* Lokale Speichermöglichkeit vorab überprüfen. */

    const probeKey =

        EXCLUSION_STORAGE_KEY + ".test";

    try {

        localStorage.setItem(probeKey, "1");

        if (localStorage.getItem(probeKey) !== "1") {

            throw new Error("Speicherung fehlgeschlagen.");

        }

        localStorage.removeItem(probeKey);

    } catch {

        throw new Error(

            "Dieser Browser erlaubt keine dauerhafte " +
            "Speicherung der Ausschlusskennung."

        );

    }


    /* Ausschluss beim geschützten Statistikserver anlegen. */

    const data = await adminRequest(

        "/excluded-browsers/add",

        "POST",

        {

            name,

            browser: info.browser,

            device: info.device,

            operatingSystem: info.operatingSystem

        }

    );

    if (

        typeof data.id !== "string" ||

        typeof data.token !== "string"

    ) {

        throw new Error(

            "Der Statistikserver hat keine gültige " +
            "Ausschlusskennung geliefert."

        );

    }

    try {

        saveBrowserExclusion(

            data.id,

            data.token

        );

    } catch (error) {

        /*
           Falls die lokale Speicherung fehlschlägt,
           den neu angelegten Servereintrag wieder entfernen.
        */

        try {

            await adminRequest(

                "/excluded-browsers/remove",

                "POST",

                {

                    id: data.id

                }

            );

        } catch {

            console.warn(

                "R.M.B.: Der unvollständige Browserausschluss " +
                "konnte serverseitig nicht entfernt werden."

            );

        }

        throw error;

    }

    return {

        success: true,

        alreadyExcluded: false,

        id: data.id,

        name

    };

}


/* ==========================================================
   12 – BROWSER WIEDER ZUR STATISTIK ZULASSEN

   Der Ausschluss kann auch von einem anderen
   Administrator-Gerät aufgehoben werden.
   ========================================================== */

async function removeExcludedBrowser(id) {

    if (

        typeof id !== "string" ||

        !id ||

        id.length > 128

    ) {

        throw new Error(

            "Ungültiger Browser."

        );

    }

    const data = await adminRequest(

        "/excluded-browsers/remove",

        "POST",

        {

            id

        }

    );

    const current = getBrowserExclusion();

    if (current?.id === id) {

        clearBrowserExclusion();

    }

    return data;

}


/* ==========================================================
   13 – AKTUELLEN BROWSER WIEDER ZULASSEN
   ========================================================== */

async function allowCurrentBrowser() {

    await getAdminToken();

    const current = getBrowserExclusion();

    if (!current) {

        return {

            success: true,

            alreadyAllowed: true

        };

    }

    return removeExcludedBrowser(

        current.id

    );

}


/* ==========================================================
   14 – SEITENAUFRUF AN CLOUDFLARE SENDEN

   Angemeldete Administratoren werden nicht gezählt.

   Bei dauerhaft ausgeschlossenen Browsern wird
   die Ausschlusskennung serverseitig geprüft.

   Dadurch funktioniert der Ausschluss auch nach
   der Administratorabmeldung.

   Normale Besucher erhalten weiterhin weder
   Statistik-Cookies noch dauerhafte Besucherkennungen.
   ========================================================== */

async function recordPageView(page) {

    if (!VALID_PAGES.includes(page)) {

        return;

    }

    await initializeStatistics();

    if (isAdmin()) {

        return;

    }

    if (lastTrackedPage === page) {

        return;

    }

    const exclusion = getBrowserExclusion();

    const payload = {

        page

    };

    if (exclusion) {

        payload.exclusionToken = exclusion.token;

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

            referrerPolicy: "no-referrer",

            body: JSON.stringify(payload)

        }

    );

    if (!result.ok) {

        throw new Error(

            "Besucherzählung fehlgeschlagen: HTTP "

            + result.status

        );

    }

    const data = await result.json();

    if (data?.success !== true) {

        throw new Error(

            "Der Seitenaufruf konnte nicht verarbeitet werden."

        );

    }


    /* Browser ist dauerhaft ausgeschlossen. */

    if (data.excluded === true) {

        lastTrackedPage = page;

        return;

    }


    /*
       Wurde der Ausschluss auf einem anderen Gerät
       aufgehoben, entfernt dieser Browser seine
       bisherige lokale Ausschlusskennung.

       Der aktuelle Seitenaufruf wird bereits
       vom Worker regulär gezählt.
    */

    if (

        exclusion &&

        data.exclusionRevoked === true

    ) {

        const current = getBrowserExclusion();

        if (current?.token === exclusion.token) {

            clearBrowserExclusion();

        }

    }

    lastTrackedPage = page;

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

    if (!detectPage()) {

        return Promise.resolve();

    }

    currentPage = page;

    return enqueue(

        () => recordPageView(page)

    );

}


/* ==========================================================
   16 – GESCHÜTZTE STATISTIK ABRUFEN
   ========================================================== */

async function readStatistics() {

    return adminRequest(

        "/statistics"

    );

}


/* ==========================================================
   17 – STATISTIKARCHIV ABRUFEN

   Schnittstelle für die separate Archivseite.
   ========================================================== */

async function readStatisticsArchive() {

    return adminRequest(

        "/statistics/archive"

    );

}


/* ==========================================================
   18 – ZWISCHENSTAND SPEICHERN UND ZURÜCKSETZEN

   Die bisherige Statistik wird archiviert.
   Anschließend beginnt der Live-Zähler erneut bei null.

   Historische Tages-, Wochen-, Monats- und
   Jahresauswertungen bleiben erhalten.
   ========================================================== */

async function saveAndResetStatistics() {

    return adminRequest(

        "/statistics/reset",

        "POST",

        {

            archive: true

        }

    );

}


/* ==========================================================
   19 – DEUTSCHE FEHLERMELDUNGEN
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

        case "auth/user-token-expired":

            return "Die Anmeldung ist abgelaufen. Bitte melde dich erneut an.";

        default:

            return error?.message ||

                "Ein technischer Fehler ist aufgetreten.";

    }

}


/* ==========================================================
   20 – SCHNITTSTELLE ZUR STATISTIKSEITE
   ========================================================== */

window.RMBStatistics = {

    initialize: initializeStatistics,

    trackPage,

    readStatistics,

    getAdminToken,

    isAdmin,

    getGermanErrorMessage,

    getBrowserInformation,

    getCurrentExcludedBrowserId,

    hasLocalBrowserExclusion,

    readExcludedBrowsers,

    excludeCurrentBrowser,

    removeExcludedBrowser,

    allowCurrentBrowser,

    readStatisticsArchive,

    saveAndResetStatistics

};


/* ==========================================================
   21 – ÄNDERUNGEN DER BROWSERKENNUNG ERKENNEN

   Berücksichtigt Änderungen innerhalb desselben
   Browsers, beispielsweise über einen zweiten Tab.
   ========================================================== */

window.addEventListener(

    "storage",

    event => {

        if (

            event.key === EXCLUSION_STORAGE_KEY ||

            event.key === null

        ) {

            lastTrackedPage = null;

        }

    }

);


/* ==========================================================
   22 – AUTOMATISCHER START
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


    /* Automatische Besucherzählung. */

    trackPage(currentPage).catch(() => {});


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
   23 – START NACH VOLLSTÄNDIGEM LADEN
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
