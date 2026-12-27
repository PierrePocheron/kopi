// Owns org.gnome.DisplayManager on the fake system bus. GNOME Shell creates
// its screen shield, and so allows locking, only when GDM answers there.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const MANAGER_XML = `
<node>
  <interface name="org.gnome.DisplayManager.Manager">
    <method name="RegisterSession">
      <arg type="a{sv}" direction="in"/>
    </method>
    <property name="Version" type="s" access="read"/>
  </interface>
</node>`;

const manager = Gio.DBusExportedObject.wrapJSObject(MANAGER_XML, {
    Version: '48.0',
    RegisterSession() {},
});
const loop = new GLib.MainLoop(null, false);

Gio.bus_own_name(Gio.BusType.SYSTEM, 'org.gnome.DisplayManager', Gio.BusNameOwnerFlags.NONE,
    connection => manager.export(connection, '/org/gnome/DisplayManager/Manager'),
    () => print('fake-gdm: ready'),
    () => loop.quit());
loop.run();
