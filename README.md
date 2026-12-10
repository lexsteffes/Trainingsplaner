# Trainingsplaner

Offline-fähige Web-App (PWA) zum Planen von Trainingseinheiten, Erfassen der Anwesenheit
und Drucken eines A4-Trainingsplans (Vorder- und Rückseite).

## Online stellen (GitHub Pages)
1. Auf github.com ein neues **öffentliches** Repository anlegen, z.B. `trainingsplaner`.
2. Alle Dateien aus diesem Ordner hochladen („Add file“ → „Upload files“, Ordner `css`, `js`, `icons` mit hineinziehen).
3. Repository → Settings → Pages → Source: „Deploy from a branch“, Branch `main`, Ordner `/ (root)` → Save.
4. Nach ca. 1 Minute läuft die App unter `https://<dein-name>.github.io/trainingsplaner/`.

Spielerdaten liegen **nicht** in diesem Repository, sondern auf dem Gerät und (optional) in einem
separaten **privaten** Daten-Repository (Einrichtung in der App unter Einstellungen).

## Updates
Bei Änderungen an den Dateien `VERSION` in `sw.js` und `APP_VERSION` in `js/app.js` erhöhen,
damit installierte Apps die neue Version laden.
