.PHONY: test schemas test-shell pack

UUID = kopi@pierre.local
ZIP = $(UUID).shell-extension.zip
PACK_ALLOWED = (metadata\.json|extension\.js|prefs\.js|stylesheet\.css|schemas/|schemas/org\.gnome\.shell\.extensions\.kopi\.gschema\.xml|(core|shell)/([a-zA-Z]+\.js)?)

test:
	gjs -m tests/run.js

schemas:
	glib-compile-schemas --strict extension/schemas

test-shell: schemas
	tests/shell/run-isolated.sh

pack:
	gnome-extensions pack extension --force --out-dir=. --extra-source=core --extra-source=shell
	@if zipinfo -1 $(ZIP) | grep -vxE '$(PACK_ALLOWED)'; then echo "pack: unexpected files in $(ZIP)" >&2; exit 1; fi
	zipinfo -1 $(ZIP)
