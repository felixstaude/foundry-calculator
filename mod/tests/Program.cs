using System;
using System.Collections.Generic;
using ResearchSync;

internal static class Program
{
    private static int failed;

    private static void Check(bool ok, string what)
    {
        Console.WriteLine((ok ? "ok   " : "FAIL ") + what);
        if (!ok)
        {
            failed++;
        }
    }

    private static int Main()
    {
        Check(ModCode.Normalize("12345-67890") == "1234567890", "code with dash");
        Check(ModCode.Normalize(" 12345 67890\n") == "1234567890", "code with spaces");
        Check(ModCode.Normalize("123456789") == null, "9 digits refused");
        Check(ModCode.Normalize("12345678901") == null, "11 digits refused");
        Check(ModCode.Normalize("12345a7890") == null, "letters refused");
        Check(ModCode.Normalize("1234567890\"}") == null, "quotes refused");
        Check(ModCode.Normalize(new string('1', 100)) == null, "long input refused");
        Check(ModCode.Normalize(null) == null, "null refused");
        Check(ModCode.Format("1234567890") == "12345-67890", "format");
        Check(ModCode.FilterTyping("12a-34 5678901234") == "1234567890", "typing keeps 10 digits");

        var state = new ResearchState(
            "0.6.0.29665",
            new[] { "_base_b", "_base_a", "_base_a", "bad\"id", "x y", null, new string('a', 101) },
            new[] { "_base_u" },
            new[] { new KeyValuePair<string, int>("_base_pumpjack_efficiency", 3), new KeyValuePair<string, int>("bad id", 1), new KeyValuePair<string, int>("_base_zero", 0) });
        string json = state.ToJson("0123456789");
        Check(json == "{\"code\":\"0123456789\",\"game\":\"0.6.0.29665\",\"research\":[\"_base_a\",\"_base_b\"],\"unlocks\":[\"_base_u\"],\"levels\":{\"_base_pumpjack_efficiency\":3,\"_base_zero\":0}}", "json: sorted, unique, unsafe ids left out, level 0 kept\n     " + json);
        Check(new ResearchState("1.0\"", new string[0], null, null).Game == "unknown", "unsafe version replaced");
        bool threw = false;
        try
        {
            state.ToJson("12\"");
        }
        catch (ArgumentException)
        {
            threw = true;
        }
        Check(threw, "invalid code never goes into the json");
        Check(state.Fingerprint() == new ResearchState("0.6.0.29665", new[] { "_base_a", "_base_b" }, new[] { "_base_u" }, new[] { new KeyValuePair<string, int>("_base_zero", 0), new KeyValuePair<string, int>("_base_pumpjack_efficiency", 3), new KeyValuePair<string, int>("_base_neg", -1) }).Fingerprint(), "fingerprint ignores order and duplicates");

        Check(SendResults.FromStatus(200, false) == SendResult.Ok, "200 ok");
        Check(SendResults.FromStatus(404, false) == SendResult.UnknownCode, "404 unknown code");
        Check(SendResults.FromStatus(429, false) == SendResult.TooOften, "429 too often");
        Check(SendResults.FromStatus(400, false) == SendResult.Rejected, "400 rejected");
        Check(SendResults.FromStatus(502, false) == SendResult.NetworkError, "502 network");
        Check(SendResults.FromStatus(0, true) == SendResult.NetworkError, "no connection");

        Console.WriteLine(failed == 0 ? "all passed" : failed + " failed");
        return failed == 0 ? 0 : 1;
    }
}
