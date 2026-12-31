package io.onpurpose.app;

import static org.junit.Assert.*;
import org.junit.Test;

public class ServerTest {
    @Test public void cleansAddresses() {
        assertEquals("https://onpurpose.io", Server.clean(" OnPurpose.io/app "));
        assertEquals("http://192.168.1.20:3000", Server.clean("192.168.1.20:3000"));
        assertEquals("https://a.co", Server.clean("https://a.co:443/x?y"));
        for (String bad : new String[] {"", "hello", "http://a.co", "javascript:alert(1)", "https://a.co@evil.co", "file:///etc", "two words", "http://10.0.0.1.evil.co"}) assertNull(bad, Server.clean(bad));
    }
    @Test public void keepsOtherSitesOut() {
        String s = "https://a.co";
        assertTrue(Server.owns(s, "https://a.co/app#/posts"));
        for (String other : new String[] {"https://a.co.evil.co/", "https://evil.co/https://a.co", "http://a.co/", "https://a.co:8443/", "https://a.co\\@evil.co/", "onpurpose://server"}) assertFalse(other, Server.owns(s, other));
    }
}
