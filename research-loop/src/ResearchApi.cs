using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using HarmonyLib;
using UnityEngine;

namespace ResearchLoop
{
    /// <summary>One endless research as the window shows it.</summary>
    internal sealed class EndlessResearch
    {
        public string Id;
        public string Name;
        public object Template;
    }

    /// <summary>
    /// The game's research API, found by reflection once per world, because FOUNDRY does not document it and updates
    /// may rename it. Four things are needed:
    ///  - the research templates, and which of them are endless (flag ENDLESS_RESEARCH),
    ///  - whether a research is finished (to know if an endless research is unlocked yet),
    ///  - whether research is running or queued (the loop only adds when nothing is),
    ///  - a way to queue a research: preferably the game's own network event (GameRoot.addLockstepEvent), which is
    ///    what the research window uses in multiplayer too, otherwise a queue method of ResearchSystem.
    /// Everything that was picked, and every candidate seen, goes to Player.log as "[ResearchLoop] …". The Diagnose
    /// button writes a full list of the research types to &lt;user data&gt;/ResearchLoop/diagnose.txt.
    /// Methods whose names suggest finishing, unlocking or cheating are never called.
    /// </summary>
    internal sealed class ResearchApi
    {
        private readonly Type systemType;
        private readonly Type templateType;
        private readonly MemberInfo singleton;
        private readonly MethodInfo doneCheck;
        private readonly bool doneTakesTemplate;
        private readonly MethodInfo levelMethod;
        private readonly bool levelTakesTemplate;
        private readonly Busy busy;
        private readonly List<Queuer> queuers;
        private List<object> templates;

        public int QueuerIndex { get; private set; }
        public int QueuerCount => queuers.Count;
        public Queuer CurrentQueuer => QueuerIndex < queuers.Count ? queuers[QueuerIndex] : null;

        public bool CanQueue => systemType != null && CurrentQueuer != null && busy != null;

        public string Description => "system: " + (systemType != null ? systemType.Name + "." + (singleton?.Name ?? "(none)") : "NOT FOUND")
            + "; done check: " + (doneCheck != null ? Sig(doneCheck) : "not found (all endless research counts as unlocked)")
            + "; levels: " + (levelMethod != null ? Sig(levelMethod) : "not found")
            + "; busy check: " + (busy?.Describe() ?? "NOT FOUND")
            + "; queue: " + (CurrentQueuer?.Describe() ?? "NOT FOUND")
            + (queuers.Count > 1 ? $" (candidate {QueuerIndex + 1} of {queuers.Count})" : "");

        private ResearchApi(Type systemType, Type templateType, MemberInfo singleton, MethodInfo doneCheck, bool doneTakesTemplate,
            MethodInfo levelMethod, bool levelTakesTemplate, Busy busy, List<Queuer> queuers)
        {
            this.systemType = systemType;
            this.templateType = templateType;
            this.singleton = singleton;
            this.doneCheck = doneCheck;
            this.doneTakesTemplate = doneTakesTemplate;
            this.levelMethod = levelMethod;
            this.levelTakesTemplate = levelTakesTemplate;
            this.busy = busy;
            this.queuers = queuers;
        }

        public static ResearchApi Create(int preferredQueuer)
        {
            Type system = AccessTools.TypeByName("ResearchSystem");
            Type template = AccessTools.TypeByName("ResearchTemplate");
            MemberInfo single = system != null ? Reflect.FindSingleton(system) : null;

            MethodInfo done = null;
            bool doneTemplate = false;
            MethodInfo level = null;
            bool levelTemplate = false;
            Busy busy = null;
            var queuers = new List<Queuer>();
            if (system != null && template != null)
            {
                done = FindDoneCheck(system, template, out doneTemplate);
                level = FindLevelMethod(system, template, out levelTemplate);
                busy = Busy.Find(system, template);
                queuers = Queuer.FindAll(system, template);
            }
            var api = new ResearchApi(system, template, single, done, doneTemplate, level, levelTemplate, busy, queuers);
            api.QueuerIndex = preferredQueuer >= 0 && preferredQueuer < queuers.Count ? preferredQueuer : 0;
            Plugin.Log("queue candidates: " + (queuers.Count == 0 ? "none" : string.Join(" | ", queuers.Select((q, i) => $"{i + 1}: {q.Describe()}"))));
            return api;
        }

        /// <summary>Switches to the next queue candidate (for the in-game test, when the first one does nothing).</summary>
        public void NextQueuer()
        {
            if (queuers.Count > 0)
            {
                QueuerIndex = (QueuerIndex + 1) % queuers.Count;
                Plugin.Log("queue method now: " + CurrentQueuer.Describe());
            }
        }

        private object System()
        {
            try
            {
                return singleton is FieldInfo f ? f.GetValue(null) : (singleton as PropertyInfo)?.GetValue(null);
            }
            catch (Exception)
            {
                return null;
            }
        }

        public bool Ready => systemType != null && System() != null;

        public List<object> Templates()
        {
            if (templates == null || templates.Count == 0)
            {
                templates = templateType != null ? Template.All(templateType) : new List<object>();
            }
            return templates;
        }

        public object Find(string id) => Templates().FirstOrDefault(t => Template.Identifier(t) == id);

        /// <summary>All endless research of the game and of other mods (not the demo-only one).</summary>
        public List<EndlessResearch> Endless()
        {
            return Templates()
                .Where(t =>
                {
                    string flags = Template.Get(t, "flags")?.ToString() ?? "";
                    return flags.Split(new[] { ',', ' ', '|' }, StringSplitOptions.RemoveEmptyEntries).Contains("ENDLESS_RESEARCH")
                        && !flags.Contains("HIDE_IN_NON_DEMO_BUILD");
                })
                .Select(t => new EndlessResearch { Id = Template.Identifier(t), Name = Template.Name(t), Template = t })
                .OrderBy(e => e.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();
        }

        /// <summary>Whether a research is finished; null when unknown.</summary>
        public bool? IsDone(object template)
        {
            object system = System();
            if (doneCheck == null || template == null || (system == null && !doneCheck.IsStatic))
            {
                return null;
            }
            try
            {
                object arg = doneTakesTemplate ? template : Template.Id(template);
                return arg == null ? (bool?)null : (bool)doneCheck.Invoke(doneCheck.IsStatic ? null : system, new[] { arg });
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>
        /// An endless research can be queued when all research it depends on is finished. Without a done check every
        /// endless research counts as unlocked (the game then refuses what is not).
        /// </summary>
        public bool IsUnlocked(object template)
        {
            if (template == null)
            {
                return false;
            }
            foreach (string dep in Template.Dependencies(template))
            {
                if (IsDone(Find(dep)) == false)
                {
                    return false;
                }
            }
            return true;
        }

        public int? Level(object template)
        {
            object system = System();
            if (levelMethod == null || template == null || (system == null && !levelMethod.IsStatic))
            {
                return null;
            }
            try
            {
                object arg = levelTakesTemplate ? template : Template.Id(template);
                if (arg == null)
                {
                    return null;
                }
                long v = Convert.ToInt64(levelMethod.Invoke(levelMethod.IsStatic ? null : system, new[] { arg }));
                return v >= 0 && v < 1000000 ? (int)v : (int?)null;
            }
            catch (Exception)
            {
                return null;
            }
        }

        /// <summary>True: research is running or queued. Null: cannot tell (then the loop does nothing).</summary>
        public bool? IsBusy() => busy?.Read(System());

        /// <summary>Queues a research. Returns an error text, or null when the call went through.</summary>
        public string Queue(object template)
        {
            Queuer q = CurrentQueuer;
            if (q == null)
            {
                return "no queue method";
            }
            try
            {
                q.Invoke(System(), template);
                return null;
            }
            catch (Exception e)
            {
                string msg = (e.InnerException ?? e).Message;
                Plugin.Warn($"queue via {q.Describe()} failed: {e.InnerException ?? e}");
                return msg;
            }
        }

        // ---------- Finding the API ----------

        private static readonly string[] Forbidden =
        {
            "finish", "complete", "unlock", "cheat", "debug", "instant", "force", "remove", "cancel", "dequeue", "clear",
            "reset", "load", "save", "serial", "deserial", "skip", "grant", "give", "admin", "test", "delete", "abort",
        };

        internal static bool IsForbidden(string name)
        {
            string n = name.ToLowerInvariant();
            return Forbidden.Any(n.Contains);
        }

        private static MethodInfo FindDoneCheck(Type system, Type template, out bool takesTemplate)
        {
            takesTemplate = false;
            string[] preferred =
            {
                "isResearchDone", "isResearchCompleted", "isResearchFinished", "isResearched", "isResearchComplete",
                "hasResearch", "hasResearched", "isResearchUnlocked",
            };
            string[] words = { "done", "complete", "finished", "researched" };
            string[] excluded = { "queue", "visible", "available", "can", "auto", "progress", "current", "notif", "hidden", "demo", "require", "depend", "running", "active", "pending" };
            var methods = AccessTools.GetDeclaredMethods(system)
                .Where(m => m.ReturnType == typeof(bool) && !m.IsGenericMethod && m.GetParameters().Length == 1)
                .ToList();
            foreach (bool wantTemplate in new[] { true, false })
            {
                Type param = wantTemplate ? template : typeof(ulong);
                MethodInfo m = preferred.Select(n => methods.FirstOrDefault(x => x.Name == n && x.GetParameters()[0].ParameterType == param)).FirstOrDefault(x => x != null)
                    ?? methods
                        .Where(x => x.GetParameters()[0].ParameterType == param)
                        .Where(x => x.Name.StartsWith("is", StringComparison.OrdinalIgnoreCase) || x.Name.StartsWith("has", StringComparison.OrdinalIgnoreCase))
                        .Where(x => words.Any(w => x.Name.ToLowerInvariant().Contains(w)) && !excluded.Any(w => x.Name.ToLowerInvariant().Contains(w)))
                        .OrderBy(x => x.Name.Length)
                        .FirstOrDefault();
                if (m != null)
                {
                    takesTemplate = wantTemplate;
                    return m;
                }
            }
            return null;
        }

        private static MethodInfo FindLevelMethod(Type system, Type template, out bool takesTemplate)
        {
            takesTemplate = false;
            string[] words = { "endless", "count", "level", "completion" };
            string[] bad = { "require", "sciencepack", "cost", "input", "time", "queue", "max", "progress", "manual" };
            foreach (MethodInfo m in AccessTools.GetDeclaredMethods(system))
            {
                if (!Reflect.IsInteger(m.ReturnType) || m.GetParameters().Length != 1 || m.IsGenericMethod)
                {
                    continue;
                }
                string name = m.Name.ToLowerInvariant();
                if (!(name.StartsWith("get") || name.StartsWith("is") || name.StartsWith("has")))
                {
                    continue;
                }
                if (!(name.Contains("research") || name.Contains("endless")) || !words.Any(name.Contains) || bad.Any(name.Contains))
                {
                    continue;
                }
                Type p = m.GetParameters()[0].ParameterType;
                if (p == template)
                {
                    takesTemplate = true;
                    return m;
                }
                if (p == typeof(ulong))
                {
                    return m;
                }
            }
            return null;
        }

        internal static string Sig(MethodBase m) =>
            $"{m.DeclaringType?.Name}.{(m is ConstructorInfo ? "new" : m.Name)}({string.Join(", ", m.GetParameters().Select(p => p.ParameterType.Name + " " + p.Name))})"
            + (m is MethodInfo mi ? " -> " + mi.ReturnType.Name : "");

        /// <summary>Whether research is running or queued, from ResearchSystem's own state.</summary>
        private sealed class Busy
        {
            private readonly MethodInfo isIdle;   // e.g. isResearchQueueEmpty(): true = idle
            private readonly MethodInfo isActive; // e.g. isResearching(): true = busy
            private readonly List<MemberInfo> state = new List<MemberInfo>(); // queue collections, current research

            public string Describe()
            {
                var parts = new List<string>();
                if (isIdle != null) parts.Add("idle=" + Sig(isIdle));
                if (isActive != null) parts.Add("busy=" + Sig(isActive));
                parts.AddRange(state.Select(m => $"{m.DeclaringType?.Name}.{m.Name}:{Reflect.TypeOf(m).Name}"));
                return string.Join(", ", parts);
            }

            public static Busy Find(Type system, Type template)
            {
                var b = new Busy(system, template);
                return b.isIdle != null || b.isActive != null || b.state.Count > 0 ? b : null;
            }

            private Busy(Type system, Type template)
            {
                var none = system.GetMethods(Reflect.All)
                    .Where(m => m.ReturnType == typeof(bool) && m.GetParameters().Length == 0 && !m.IsGenericMethod && !m.IsSpecialName)
                    .Where(m => m.Name.StartsWith("is", StringComparison.OrdinalIgnoreCase) || m.Name.StartsWith("has", StringComparison.OrdinalIgnoreCase))
                    .ToList();
                isIdle = none.FirstOrDefault(m =>
                {
                    string n = m.Name.ToLowerInvariant();
                    return n.Contains("research") && n.Contains("queue") && n.Contains("empty");
                });
                isActive = none.FirstOrDefault(m =>
                {
                    string n = m.Name.ToLowerInvariant();
                    return (n == "isresearching" || n == "hasactiveresearch" || n == "hascurrentresearch" || n == "isresearchactive" || n == "isanyresearchactive" || n == "isresearchrunning");
                });
                foreach (MemberInfo m in system.GetFields(Reflect.All).Cast<MemberInfo>()
                    .Concat(system.GetProperties(Reflect.All).Where(p => p.GetIndexParameters().Length == 0 && p.GetGetMethod(true) != null)))
                {
                    if (m is FieldInfo fi && fi.IsStatic && fi.FieldType == system)
                    {
                        continue;
                    }
                    string n = m.Name.ToLowerInvariant();
                    Type t = Reflect.TypeOf(m);
                    bool collection = typeof(ICollection).IsAssignableFrom(t) || t.GetInterfaces().Any(i => i.IsGenericType && i.GetGenericTypeDefinition() == typeof(IReadOnlyCollection<>));
                    if (collection && n.Contains("queue") && !n.Contains("event") && !n.Contains("notif") && !n.Contains("finished") && !n.Contains("completed") && !n.Contains("history"))
                    {
                        state.Add(m);
                    }
                    else if ((n.Contains("current") || n.Contains("active")) && n.Contains("research") && (t == template || t == typeof(ulong)))
                    {
                        state.Add(m);
                    }
                }
            }

            public bool? Read(object system)
            {
                if (system == null)
                {
                    return null;
                }
                try
                {
                    if (isActive != null && (bool)isActive.Invoke(isActive.IsStatic ? null : system, null))
                    {
                        return true;
                    }
                    bool? result = null;
                    if (isIdle != null)
                    {
                        result = !(bool)isIdle.Invoke(isIdle.IsStatic ? null : system, null);
                        if (result == true)
                        {
                            return true;
                        }
                    }
                    foreach (MemberInfo m in state)
                    {
                        object owner = Reflect.IsStatic(m) ? null : system;
                        object v = m is FieldInfo f ? f.GetValue(owner) : ((PropertyInfo)m).GetValue(owner);
                        bool busyNow = v switch
                        {
                            null => false,
                            ulong id => id != 0,
                            ICollection c => c.Count > 0,
                            _ => Reflect.Count(v) > 0,
                        };
                        if (busyNow)
                        {
                            return true;
                        }
                        result = false;
                    }
                    if (isActive != null)
                    {
                        result = false;
                    }
                    return result;
                }
                catch (Exception e)
                {
                    Plugin.Warn("busy check failed: " + (e.InnerException ?? e).Message);
                    return null;
                }
            }
        }
    }

    /// <summary>
    /// One way to queue a research: a lockstep event (constructed and handed to GameRoot.addLockstepEvent) or a method
    /// of ResearchSystem. Parameters are filled by their names: the research (template, id or identifier) and, for
    /// events, the local player (character/username hash). Candidates with a parameter that cannot be filled are not
    /// used.
    /// </summary>
    internal sealed class Queuer
    {
        private readonly MethodBase target;
        private readonly Func<object, object>[] args;
        private readonly MethodInfo addEvent;
        public readonly int Score;

        private Queuer(MethodBase target, Func<object, object>[] args, MethodInfo addEvent, int score)
        {
            this.target = target;
            this.args = args;
            this.addEvent = addEvent;
            Score = score;
        }

        public string Describe() => addEvent != null ? $"{ResearchApi.Sig(addEvent)} with {ResearchApi.Sig(target)}" : ResearchApi.Sig(target);

        public void Invoke(object system, object template)
        {
            object[] values = args.Select(a => a(template)).ToArray();
            if (target is ConstructorInfo ctor)
            {
                object ev = ctor.Invoke(values);
                addEvent.Invoke(null, new[] { ev });
            }
            else
            {
                var m = (MethodInfo)target;
                m.Invoke(m.IsStatic ? null : system, values);
            }
        }

        private static readonly string[] EventWords = { "queue", "start", "select", "set", "add", "begin", "research" };
        private static readonly string[] MethodNames =
        {
            "queueResearch", "addResearchToQueue", "enqueueResearch", "addToResearchQueue", "researchQueue_add",
            "queueResearchTemplate", "addResearch", "startResearch", "setCurrentResearch", "selectResearch",
        };

        public static List<Queuer> FindAll(Type system, Type template)
        {
            var found = new List<Queuer>();
            MethodInfo addEvent = FindAddLockstepEvent();
            if (addEvent != null)
            {
                Type eventBase = addEvent.GetParameters()[0].ParameterType;
                foreach (Type t in Reflect.Types(system.Assembly))
                {
                    if (t.IsAbstract || !eventBase.IsAssignableFrom(t) || !t.Name.ToLowerInvariant().Contains("research") || ResearchApi.IsForbidden(t.Name))
                    {
                        continue;
                    }
                    int score = 100 + NameScore(t.Name);
                    foreach (ConstructorInfo c in t.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
                    {
                        Func<object, object>[] a = FillParameters(c.GetParameters(), template, true);
                        if (a != null && c.GetParameters().Length > 0)
                        {
                            found.Add(new Queuer(c, a, addEvent, score));
                        }
                    }
                }
            }
            foreach (MethodInfo m in system.GetMethods(Reflect.All))
            {
                if (m.IsGenericMethod || m.IsSpecialName || ResearchApi.IsForbidden(m.Name) || m.GetParameters().Length == 0)
                {
                    continue;
                }
                string n = m.Name.ToLowerInvariant();
                int known = Array.FindIndex(MethodNames, x => x.Equals(m.Name, StringComparison.OrdinalIgnoreCase));
                bool fits = known >= 0 || (n.Contains("queue") && (n.Contains("add") || n.Contains("enqueue") || n.StartsWith("queue")));
                if (!fits || n.StartsWith("get") || n.StartsWith("is") || n.StartsWith("has") || n.StartsWith("on"))
                {
                    continue;
                }
                Func<object, object>[] a = FillParameters(m.GetParameters(), template, false);
                if (a != null)
                {
                    found.Add(new Queuer(m, a, null, (known >= 0 ? 50 - known : 10) - (n.Contains("internal") ? 20 : 0)));
                }
            }
            return found.OrderByDescending(q => q.Score).ThenBy(q => q.Describe(), StringComparer.Ordinal).ToList();
        }

        private static int NameScore(string typeName)
        {
            string n = typeName.ToLowerInvariant();
            int s = 0;
            if (n.Contains("queue")) s += 20;
            if (n.Contains("add") || n.Contains("enqueue")) s += 10;
            if (n.Contains("start") || n.Contains("select") || n.Contains("set")) s += 5;
            if (n.Contains("reorder") || n.Contains("move") || n.Contains("swap") || n.Contains("priority")) s -= 50;
            return s;
        }

        private static MethodInfo FindAddLockstepEvent()
        {
            Type root = AccessTools.TypeByName("GameRoot");
            return root?.GetMethods(BindingFlags.Public | BindingFlags.Static)
                .FirstOrDefault(m => m.Name == "addLockstepEvent" && m.GetParameters().Length == 1 && !m.IsGenericMethod);
        }

        /// <summary>Values for each parameter, from the research template; null when one cannot be filled safely.</summary>
        private static Func<object, object>[] FillParameters(ParameterInfo[] ps, Type template, bool isEvent)
        {
            var result = new Func<object, object>[ps.Length];
            bool hasResearch = false;
            for (int i = 0; i < ps.Length; i++)
            {
                ParameterInfo p = ps[i];
                string n = (p.Name ?? "").ToLowerInvariant();
                Type t = p.ParameterType;
                bool player = n.Contains("character") || n.Contains("user") || n.Contains("player") || n.Contains("client") || n.Contains("owner");
                if (t == template)
                {
                    result[i] = tpl => tpl;
                    hasResearch = true;
                }
                else if (t == typeof(ulong) && player)
                {
                    result[i] = _ => LocalPlayer.Hash();
                }
                else if (t == typeof(ulong) && (n.Contains("research") || n.Contains("template") || n == "id"))
                {
                    result[i] = tpl => Template.Id(tpl) ?? throw new InvalidOperationException("template has no id");
                    hasResearch = true;
                }
                else if (t == typeof(string) && (n.Contains("research") || n.Contains("identifier")))
                {
                    result[i] = tpl => Template.Identifier(tpl);
                    hasResearch = true;
                }
                else if (t == typeof(bool) && (n.Contains("front") || n.Contains("first") || n.Contains("top") || n.Contains("prepend") || n.Contains("immediate") || n.Contains("priority")))
                {
                    result[i] = _ => false; // add at the end, behind what the player queued
                }
                else if (t == typeof(bool) && (n.Contains("add") || n.Contains("enqueue") || n.Contains("append") || n.Contains("back") || n.Contains("end") || n.Contains("notify") || n.Contains("sync")))
                {
                    result[i] = _ => true;
                }
                else if (p.HasDefaultValue)
                {
                    object d = p.DefaultValue;
                    result[i] = _ => d;
                }
                else
                {
                    return null;
                }
            }
            return hasResearch ? result : null;
        }
    }

    /// <summary>The local player, for lockstep events that carry who sent them.</summary>
    internal static class LocalPlayer
    {
        public static ulong Hash()
        {
            Type root = AccessTools.TypeByName("GameRoot");
            if (root == null)
            {
                throw new InvalidOperationException("GameRoot not found");
            }
            foreach (string name in new[] { "getClientUsernameHash", "getClientCharacterHash", "getLocalUsernameHash" })
            {
                MethodInfo m = AccessTools.Method(root, name);
                if (m != null && m.IsStatic && m.GetParameters().Length == 0 && m.ReturnType == typeof(ulong))
                {
                    return (ulong)m.Invoke(null, null);
                }
            }
            MethodInfo getChar = AccessTools.Method(root, "getClientCharacter");
            object character = getChar != null && getChar.IsStatic && getChar.GetParameters().Length == 0 ? getChar.Invoke(null, null) : null;
            if (character != null)
            {
                foreach (string name in new[] { "usernameHash", "characterHash", "playerHash" })
                {
                    object v = Template.Get(character, name);
                    if (v is ulong h)
                    {
                        return h;
                    }
                }
            }
            throw new InvalidOperationException("local player hash not found");
        }
    }

    internal static class Reflect
    {
        public const BindingFlags All = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance | BindingFlags.DeclaredOnly;

        public static bool IsInteger(Type t) =>
            t == typeof(int) || t == typeof(uint) || t == typeof(long) || t == typeof(ulong) || t == typeof(short) || t == typeof(ushort);

        public static Type TypeOf(MemberInfo m) => m is FieldInfo f ? f.FieldType : ((PropertyInfo)m).PropertyType;

        public static bool IsStatic(MemberInfo m) => m is FieldInfo f ? f.IsStatic : (((PropertyInfo)m).GetGetMethod(true)?.IsStatic ?? false);

        public static int Count(object v)
        {
            PropertyInfo p = v.GetType().GetProperty("Count", BindingFlags.Public | BindingFlags.Instance);
            return p != null && p.PropertyType == typeof(int) ? (int)p.GetValue(v) : 0;
        }

        public static IEnumerable<Type> Types(Assembly a)
        {
            try
            {
                return a.GetTypes();
            }
            catch (ReflectionTypeLoadException e)
            {
                return e.Types.Where(t => t != null);
            }
        }

        public static MemberInfo FindSingleton(Type system)
        {
            const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static;
            foreach (string name in new[] { "singleton", "Singleton", "instance", "Instance", "_singleton", "s_singleton" })
            {
                FieldInfo f = system.GetField(name, flags);
                if (f != null && system.IsAssignableFrom(f.FieldType))
                {
                    return f;
                }
                PropertyInfo p = system.GetProperty(name, flags);
                if (p != null && system.IsAssignableFrom(p.PropertyType) && p.GetIndexParameters().Length == 0)
                {
                    return p;
                }
            }
            return system.GetFields(flags).FirstOrDefault(f => f.FieldType == system);
        }
    }

    /// <summary>Fields of game templates by reflection.</summary>
    internal static class Template
    {
        private static readonly Dictionary<(Type, string), MemberInfo> Members = new Dictionary<(Type, string), MemberInfo>();

        public static object Get(object obj, string name)
        {
            if (obj == null)
            {
                return null;
            }
            Type type = obj.GetType();
            if (!Members.TryGetValue((type, name), out MemberInfo member))
            {
                member = (MemberInfo)AccessTools.Field(type, name) ?? AccessTools.Property(type, name);
                Members[(type, name)] = member;
            }
            try
            {
                return member is FieldInfo f ? f.GetValue(obj) : (member as PropertyInfo)?.GetValue(obj);
            }
            catch (Exception)
            {
                return null;
            }
        }

        public static string Identifier(object t) => Get(t, "identifier") as string;

        public static object Id(object t) => Get(t, "id") is ulong id ? (object)id : null;

        /// <summary>Display name: the game's translated name when it has one, else the template name, else the id.</summary>
        public static string Name(object t)
        {
            foreach (string m in new[] { "getLocalizedName", "getName" })
            {
                MethodInfo method = AccessTools.Method(t.GetType(), m, Type.EmptyTypes);
                if (method != null && method.ReturnType == typeof(string) && !method.IsStatic)
                {
                    try
                    {
                        if (method.Invoke(t, null) is string s && s.Length > 0)
                        {
                            return s;
                        }
                    }
                    catch (Exception)
                    {
                        // fall through to the field
                    }
                }
            }
            return (Get(t, "name") as string) ?? Identifier(t);
        }

        /// <summary>Identifiers of the research a template depends on.</summary>
        public static IEnumerable<string> Dependencies(object t)
        {
            object v = Get(t, "list_researchDependencies_str");
            if (v is IEnumerable list)
            {
                foreach (object o in list)
                {
                    if (o is string s && s.Length > 0)
                    {
                        yield return s;
                    }
                }
            }
        }

        public static List<object> All(Type type)
        {
            var result = new List<object>();
            if (typeof(UnityEngine.Object).IsAssignableFrom(type))
            {
                result.AddRange(Resources.FindObjectsOfTypeAll(type).Cast<object>());
            }
            if (result.Count == 0)
            {
                result.AddRange(FromManager(type));
            }
            return result.Where(t => Identifier(t) != null).GroupBy(Identifier, StringComparer.Ordinal).Select(g => g.First()).ToList();
        }

        private static IEnumerable<object> FromManager(Type type)
        {
            Type manager = AccessTools.TypeByName("ItemTemplateManager");
            if (manager == null)
            {
                yield break;
            }
            foreach (MethodInfo m in AccessTools.GetDeclaredMethods(manager))
            {
                if (!m.Name.StartsWith("get", StringComparison.Ordinal) || !m.IsStatic || m.GetParameters().Length != 0 || m.IsGenericMethod || !m.ReturnType.IsGenericType)
                {
                    continue;
                }
                if (!m.ReturnType.GetGenericArguments().Contains(type))
                {
                    continue;
                }
                object value;
                try
                {
                    value = m.Invoke(null, null);
                }
                catch (Exception)
                {
                    continue;
                }
                IEnumerable items = value is IDictionary dict ? dict.Values : value as IEnumerable;
                if (items != null)
                {
                    foreach (object v in items)
                    {
                        yield return v;
                    }
                }
                yield break;
            }
        }
    }

    /// <summary>
    /// Writes what the mod sees of the game's research code to a file, so a game update or a wrong pick can be fixed
    /// from one file: every type with "Research" in its name (fields, constructors, methods with parameter names) and
    /// the lockstep/client methods of GameRoot. Only names and signatures, nothing of the save.
    /// </summary>
    internal static class Diagnose
    {
        public static string Write(ResearchApi api)
        {
            var sb = new StringBuilder();
            sb.AppendLine("Research Loop diagnose, game " + Application.version + ", " + DateTime.Now.ToString("yyyy-MM-dd HH:mm"));
            sb.AppendLine(api?.Description ?? "api not created");
            if (api != null)
            {
                bool? busy = api.IsBusy();
                sb.AppendLine("busy now: " + (busy?.ToString() ?? "unknown"));
                foreach (EndlessResearch e in api.Endless())
                {
                    sb.AppendLine($"endless: {e.Id} \"{e.Name}\" level={api.Level(e.Template)?.ToString() ?? "?"} unlocked={api.IsUnlocked(e.Template)} id={Template.Id(e.Template)}");
                }
            }
            Type system = AccessTools.TypeByName("ResearchSystem");
            Assembly game = system?.Assembly ?? AccessTools.TypeByName("GameRoot")?.Assembly;
            if (game != null)
            {
                foreach (Type t in Reflect.Types(game).Where(t => t.Name.IndexOf("Research", StringComparison.OrdinalIgnoreCase) >= 0).OrderBy(t => t.FullName, StringComparer.Ordinal))
                {
                    DumpType(sb, t);
                }
            }
            Type root = AccessTools.TypeByName("GameRoot");
            if (root != null)
            {
                sb.AppendLine("== GameRoot (lockstep/client)");
                foreach (MethodInfo m in root.GetMethods(Reflect.All).Where(m => m.Name.IndexOf("lockstep", StringComparison.OrdinalIgnoreCase) >= 0 || m.Name.IndexOf("client", StringComparison.OrdinalIgnoreCase) >= 0))
                {
                    sb.AppendLine("  " + (m.IsStatic ? "static " : "") + ResearchApi.Sig(m));
                }
            }
            string file = Path.Combine(Application.persistentDataPath, Plugin.Name, "diagnose.txt");
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, sb.ToString());
            Plugin.Log("diagnose written to " + file);
            return file;
        }

        private static void DumpType(StringBuilder sb, Type t)
        {
            sb.AppendLine($"== {t.FullName} : {t.BaseType?.Name}");
            foreach (FieldInfo f in t.GetFields(Reflect.All))
            {
                sb.AppendLine($"  field {(f.IsStatic ? "static " : "")}{f.FieldType.Name} {f.Name}");
            }
            foreach (PropertyInfo p in t.GetProperties(Reflect.All))
            {
                sb.AppendLine($"  prop {p.PropertyType.Name} {p.Name}");
            }
            foreach (ConstructorInfo c in t.GetConstructors(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance))
            {
                sb.AppendLine("  " + ResearchApi.Sig(c));
            }
            foreach (MethodInfo m in t.GetMethods(Reflect.All).Where(m => !m.IsSpecialName))
            {
                sb.AppendLine("  " + (m.IsStatic ? "static " : "") + ResearchApi.Sig(m));
            }
        }
    }
}
