UUID := liquid-glass-shell@undecimer.github.io
INSTALL_DIR := $(HOME)/.local/share/gnome-shell/extensions/$(UUID)
ZIP := $(UUID).shell-extension.zip

.PHONY: all compile-schemas install pack uninstall clean

all: compile-schemas

compile-schemas:
	glib-compile-schemas --strict schemas/

install: compile-schemas
	rm -rf "$(INSTALL_DIR)"
	mkdir -p "$(INSTALL_DIR)"
	cp -r metadata.json extension.js prefs.js src schemas "$(INSTALL_DIR)/"

pack: compile-schemas
	gnome-extensions pack --force \
		--extra-source=src \
		--schema=schemas/org.gnome.shell.extensions.liquid-glass-shell.gschema.xml \
		.

uninstall:
	rm -rf "$(INSTALL_DIR)"

clean:
	rm -f schemas/gschemas.compiled $(ZIP)
