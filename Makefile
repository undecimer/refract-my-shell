UUID := refract-my-shell@undecimer.github.io
INSTALL_DIR := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)
ZIP := $(UUID).shell-extension.zip

.PHONY: all compile-schemas install install-stack pack uninstall clean

all: compile-schemas

compile-schemas:
	glib-compile-schemas --strict schemas/

install: compile-schemas
	rm -rf "$(INSTALL_DIR)"
	mkdir -p "$(INSTALL_DIR)"
	cp -r metadata.json extension.js prefs.js src schemas assets "$(INSTALL_DIR)/"

install-stack:
	./scripts/install-stack.sh

pack: compile-schemas
	gnome-extensions pack --force \
		--extra-source=src \
		--extra-source=assets \
		--schema=schemas/org.gnome.shell.extensions.refract-my-shell.gschema.xml \
		.

uninstall:
	rm -rf "$(INSTALL_DIR)"

clean:
	rm -f schemas/gschemas.compiled $(ZIP)
