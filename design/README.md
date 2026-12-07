# Shared design

`daso-tokens.css` holds the colors, radii, shadow and font that all Daso apps share. Aufmass, Lohn and the
Dashboard already use these values. Nachunternehmer, Mitarbeiter and Rechnung import the file as `daso-tokens.css`.

Workers Builds only sees one app folder, so the file is copied into each app and the copies are committed:

    node design/sync.mjs

Change a value in `design/daso-tokens.css`, run the command, commit the copies. `favicon.png` is copied the same way.

Header pattern for every app: logo, then "Daso Lüftungsbau" in bold with the app name below it (hidden below
1400px wide, as in Lohn and Dashboard), and a page title of the form "Daso · App". Navigation is text tabs in the
muted color; the active tab is violet with an amber underline.
