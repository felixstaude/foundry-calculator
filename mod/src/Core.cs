using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;

namespace ResearchSync
{
    /// <summary>
    /// Game-independent parts (no Unity, no game types), so they can be tested without the game.
    /// </summary>
    public static class ModCode
    {
        private static readonly Regex Valid = new Regex("^[0-9]{10}$");

        /// <summary>The 10 digits of a typed or pasted code (spaces, dashes ignored), or null.</summary>
        public static string Normalize(string input)
        {
            if (input == null || input.Length > 64)
            {
                return null;
            }
            var digits = new StringBuilder();
            foreach (char c in input)
            {
                if (c >= '0' && c <= '9')
                {
                    digits.Append(c);
                }
                else if (c != ' ' && c != '-' && c != '\t' && c != '\r' && c != '\n')
                {
                    return null;
                }
            }
            string code = digits.ToString();
            return Valid.IsMatch(code) ? code : null;
        }

        /// <summary>12345-67890</summary>
        public static string Format(string code) => code == null || code.Length != 10 ? "" : code.Substring(0, 5) + "-" + code.Substring(5);

        /// <summary>Only digits, at most 10 of them, for the input field while typing.</summary>
        public static string FilterTyping(string input)
        {
            if (string.IsNullOrEmpty(input))
            {
                return "";
            }
            var digits = new StringBuilder();
            foreach (char c in input)
            {
                if (c >= '0' && c <= '9' && digits.Length < 10)
                {
                    digits.Append(c);
                }
            }
            return digits.ToString();
        }
    }

    /// <summary>The research state of one game, as sent to the website.</summary>
    public sealed class ResearchState
    {
        /// <summary>Same rule as the server (server/modsync.mjs): ids that do not match are left out.</summary>
        private static readonly Regex Id = new Regex("^[A-Za-z0-9_.:-]{1,100}$");
        private static readonly Regex Version = new Regex("^[0-9A-Za-z._-]{1,40}$");
        public const int MaxIds = 3000;

        public readonly string Game;
        public readonly IReadOnlyList<string> Research;
        public readonly IReadOnlyList<string> Unlocks;
        public readonly IReadOnlyList<KeyValuePair<string, int>> Levels;

        public ResearchState(string game, IEnumerable<string> research, IEnumerable<string> unlocks, IEnumerable<KeyValuePair<string, int>> levels)
        {
            Game = game != null && Version.IsMatch(game) ? game : "unknown";
            Research = CleanIds(research);
            Unlocks = CleanIds(unlocks);
            Levels = (levels ?? Enumerable.Empty<KeyValuePair<string, int>>())
                .Where(kv => kv.Key != null && Id.IsMatch(kv.Key) && kv.Value >= 0 && kv.Value <= 1000000)
                .GroupBy(kv => kv.Key, StringComparer.Ordinal)
                .Select(g => g.First())
                .OrderBy(kv => kv.Key, StringComparer.Ordinal)
                .Take(200)
                .ToList();
        }

        private static List<string> CleanIds(IEnumerable<string> ids) =>
            (ids ?? Enumerable.Empty<string>())
                .Where(id => id != null && Id.IsMatch(id))
                .Distinct(StringComparer.Ordinal)
                .OrderBy(id => id, StringComparer.Ordinal)
                .Take(MaxIds)
                .ToList();

        /// <summary>JSON body for POST /api/mod/research. Every string matched a plain character set, so none needs escaping.</summary>
        public string ToJson(string code)
        {
            if (ModCode.Normalize(code) != code)
            {
                throw new ArgumentException("invalid mod code");
            }
            var sb = new StringBuilder(4096);
            sb.Append("{\"code\":\"").Append(code).Append("\",\"game\":\"").Append(Game).Append("\",\"research\":");
            AppendList(sb, Research);
            sb.Append(",\"unlocks\":");
            AppendList(sb, Unlocks);
            sb.Append(",\"levels\":{");
            for (int i = 0; i < Levels.Count; i++)
            {
                if (i > 0)
                {
                    sb.Append(',');
                }
                sb.Append('"').Append(Levels[i].Key).Append("\":").Append(Levels[i].Value);
            }
            sb.Append("}}");
            return sb.ToString();
        }

        /// <summary>Compares states without the code, to send only when something changed.</summary>
        public string Fingerprint() => ToJson("0000000000");

        private static void AppendList(StringBuilder sb, IReadOnlyList<string> list)
        {
            sb.Append('[');
            for (int i = 0; i < list.Count; i++)
            {
                if (i > 0)
                {
                    sb.Append(',');
                }
                sb.Append('"').Append(list[i]).Append('"');
            }
            sb.Append(']');
        }
    }

    /// <summary>What an HTTP answer of the website means for the player. The answer body is never read.</summary>
    public enum SendResult
    {
        Ok,
        UnknownCode,
        TooOften,
        Rejected,
        NetworkError,
    }

    public static class SendResults
    {
        public static SendResult FromStatus(long status, bool networkError)
        {
            if (networkError || status == 0)
            {
                return SendResult.NetworkError;
            }
            if (status == 200)
            {
                return SendResult.Ok;
            }
            if (status == 404)
            {
                return SendResult.UnknownCode;
            }
            if (status == 429)
            {
                return SendResult.TooOften;
            }
            return status >= 500 ? SendResult.NetworkError : SendResult.Rejected;
        }
    }
}
