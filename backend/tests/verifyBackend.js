const assert = require("assert");
const http = require("http");
const mongoose = require("mongoose");
const { requireTeam, teamScopeFilter, isSameTeam } = require("../middlewares/team.middleware.js");

async function runTests() {
    console.log("Running Collab Flow Backend Verification Tests...");

    // 1. Test centralized teamScopeFilter & isSameTeam
    const teamAId = new mongoose.Types.ObjectId();
    const teamBId = new mongoose.Types.ObjectId();
    const reqA = { teamId: teamAId, teamCode: "TEAM_A" };

    const filter = teamScopeFilter(reqA, { status: "Pending" });
    assert.strictEqual(String(filter.teamId), String(teamAId));
    assert.strictEqual(filter.status, "Pending");

    assert.strictEqual(isSameTeam({ teamId: teamAId }, reqA), true);
    assert.strictEqual(isSameTeam({ teamId: teamBId }, reqA), false);
    assert.strictEqual(isSameTeam({ teamCode: "TEAM_B" }, reqA), false);
    console.log("✓ Team scope filter & cross-team ownership checks passed");

    // 2. Test requireTeam middleware blocks suspended & teamless users
    let statusCode = null;
    let jsonBody = null;
    const mockRes = {
        status(code) {
            statusCode = code;
            return this;
        },
        json(body) {
            jsonBody = body;
            return this;
        },
    };

    await requireTeam({ user: { status: "suspended", teamId: teamAId } }, mockRes, () => {
        throw new Error("Should not call next for suspended user");
    });
    assert.strictEqual(statusCode, 403);
    assert.strictEqual(jsonBody.code, "ACCOUNT_SUSPENDED");

    statusCode = null;
    await requireTeam({ user: { status: "active", teamId: null, teamCode: null } }, mockRes, () => {
        throw new Error("Should not call next for user without team");
    });
    assert.strictEqual(statusCode, 403);
    assert.strictEqual(jsonBody.code, "NO_TEAM");

    let nextCalled = false;
    const reqValid = { user: { status: "active", teamId: teamAId, teamCode: "TEAM_A" }, body: { teamId: teamBId } };
    await requireTeam(reqValid, mockRes, () => {
        nextCalled = true;
    });
    assert.strictEqual(nextCalled, true);
    assert.strictEqual(String(reqValid.teamId), String(teamAId)); // Never trusts req.body.teamId
    console.log("✓ Centralized requireTeam middleware passed (suspended/no-team blocked, client teamId ignored)");

    // 3. Test Express + Socket.IO server instantiation & /api/health endpoint
    process.env.NODE_ENV = "test";
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test_jwt_secret";
    process.env.IMAGEKIT_PUBLIC_KEY = process.env.IMAGEKIT_PUBLIC_KEY || "test_pub";
    process.env.IMAGEKIT_PRIVATE_KEY = process.env.IMAGEKIT_PRIVATE_KEY || "test_priv";
    process.env.IMAGEKIT_URL_ENDPOINT = process.env.IMAGEKIT_URL_ENDPOINT || "https://ik.imagekit.io/test";
    const { server } = require("../server.js");
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;

    const healthRes = await new Promise((resolve, reject) => {
        http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
            let data = "";
            res.on("data", (chunk) => (data += chunk));
            res.on("end", () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
        }).on("error", reject);
    });

    assert.ok(healthRes.status === 200 || healthRes.status === 503);
    assert.strictEqual(healthRes.body.socket, "ready");
    assert.ok(healthRes.body.timestamp);
    console.log(`✓ Server & /api/health endpoint verified (socket=${healthRes.body.socket})`);

    server.close();
    await mongoose.disconnect().catch(() => {});
    console.log("All backend verification tests passed!");
    process.exit(0);
}

runTests().catch((err) => {
    console.error("Test failed:", err);
    process.exit(1);
});
