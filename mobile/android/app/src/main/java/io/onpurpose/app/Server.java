package io.onpurpose.app;

import java.net.URI;
import java.util.Locale;

/** Rules for which address the app may open. Kept free of Android classes so it can be unit tested. */
final class Server {
    private Server() {}

    /** Turns what someone typed into "https://host", or null if it is not usable. */
    static String clean(String typed) {
        String s = typed == null ? "" : typed.trim();
        if (s.isEmpty() || s.contains(" ")) return null;
        try {
            if (!s.contains("://")) {
                String host = URI.create("https://" + s).getHost();
                s = (host != null && isHome(host) ? "http://" : "https://") + s;
            }
            URI u = URI.create(s);
            String scheme = u.getScheme().toLowerCase(Locale.ROOT), host = u.getHost();
            if (host == null || u.getUserInfo() != null) return null;
            host = host.toLowerCase(Locale.ROOT);
            // Without https, anyone on the way could read the password.
            if (!scheme.equals("https") && !(scheme.equals("http") && isHome(host))) return null;
            if (!isHome(host) && !host.contains(".")) return null;
            int port = u.getPort();
            boolean usual = port == -1 || port == (scheme.equals("https") ? 443 : 80);
            return scheme + "://" + host + (usual ? "" : ":" + port);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    static boolean isHome(String host) {
        return host.equalsIgnoreCase("localhost") || host.toLowerCase(Locale.ROOT).endsWith(".local")
            || host.matches("(127|10)\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}|192\\.168\\.\\d{1,3}\\.\\d{1,3}|172\\.(1[6-9]|2\\d|3[01])\\.\\d{1,3}\\.\\d{1,3}");
    }

    static boolean owns(String server, String url) {
        return server != null && url != null && !url.contains("\\") && server.equals(clean(url));
    }
}
