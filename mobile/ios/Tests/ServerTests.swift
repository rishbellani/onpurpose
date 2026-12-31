import XCTest
@testable import OnPurpose

final class ServerTests: XCTestCase {
    func testCleansAddresses() {
        XCTAssertEqual(Server.clean(" OnPurpose.io/app "), "https://onpurpose.io")
        XCTAssertEqual(Server.clean("192.168.1.20:3000"), "http://192.168.1.20:3000")
        XCTAssertEqual(Server.clean("https://a.co:443/x?y"), "https://a.co")
        for bad in ["", "hello", "http://a.co", "javascript:alert(1)", "https://a.co@evil.co", "file:///etc", "two words", "http://10.0.0.1.evil.co"] { XCTAssertNil(Server.clean(bad), bad) }
    }
    func testKeepsOtherSitesOut() {
        XCTAssertTrue(Server.owns("https://a.co", URL(string: "https://a.co/app#/posts")!))
        for other in ["https://a.co.evil.co/", "https://evil.co/https://a.co", "http://a.co/", "https://a.co:8443/", "onpurpose://server"] { XCTAssertFalse(Server.owns("https://a.co", URL(string: other)!), other) }
    }
    func testReturnsFromSignIn() {
        XCTAssertEqual(Server.returnPath(URL(string: "onpurpose://oauth/youtube?code=a%2Fb&state=c")!), "/oauth/youtube?code=a%2Fb&state=c")
        XCTAssertNil(Server.returnPath(URL(string: "onpurpose://other/youtube?code=a")!))
    }
}
