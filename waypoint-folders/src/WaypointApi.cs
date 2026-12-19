using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using HarmonyLib;
using UnityEngine;

namespace WaypointFolders
{
    /// <summary>One waypoint of the game as the mod sees it.</summary>
    internal sealed class GameWaypoint
    {
        public object Obj;
        public string Key;
        public string Name;
        public bool Visible;
        public bool Shared;
        public int Index;
        public object Id;
        public object Scope;
        public object Position;
        public Color? Color;
    }

    /// <summary>
    /// The game's waypoints, found by reflection (FOUNDRY's code is not documented, names can change with updates):
    ///  - type <c>Waypoint</c> and its members (name, visible/hidden flag, id, position, colour, scope),
    ///  - lists of waypoints on the local character (<c>GameRoot.getClientCharacter()</c>) and on the
    ///    <c>SharedWaypointSystem</c>,
    ///  - ways to show or hide one: the game's lockstep events (<c>Character/ToggleWaypointVisibility</c>, saved and
    ///    synced like a click in the map), methods with "waypoint" and "visib/toggle/hide/show" in their names, and as
    ///    a last resort writing the flag directly (local only).
    /// What it picked is written to Player.log as "[WaypointFolders] ...".
    /// </summary>
    internal sealed class WaypointApi
    {
        private readonly Type waypointType;
        private readonly MemberInfo nameMember, visibleMember, idMember, positionMember, colorMember, scopeMember;
        private readonly bool visibleInverted;
        private readonly List<Setter> setters;
        private readonly Type characterType;
        private readonly Type sharedType;
        private readonly MemberInfo sharedSingleton;
        private readonly Dictionary<Type, List<MemberInfo>> listMembers = new Dictionary<Type, List<MemberInfo>>();
        /// <summary>Shown state the mod keeps itself when the game has no readable flag.</summary>
        private readonly Dictionary<string, bool> ownState = new Dictionary<string, bool>(StringComparer.Ordinal);

        public int SetterIndex { get; private set; }
        public int SetterCount => setters.Count;
        public bool Ready => waypointType != null;
        public bool CanRead => visibleMember != null;
        public string Description { get; }

        private WaypointApi(int preferredSetter)
        {
            Assembly game = AccessTools.TypeByName("GameRoot")?.Assembly;
            waypointType = game?.GetType("Waypoint") ?? AccessTools.TypeByName("Waypoint");
            characterType = game?.GetType("Character") ?? AccessTools.TypeByName("Character");
            sharedType = game?.GetType("SharedWaypointSystem") ?? AccessTools.TypeByName("SharedWaypointSystem");
            sharedSingleton = sharedType != null ? Reflect.FindSingleton(sharedType) : null;
            setters = new List<Setter>();
            if (waypointType == null)
            {
                Description = "type Waypoint not found";
                return;
            }
            List<MemberInfo> members = Reflect.Members(waypointType).ToList();
            nameMember = Pick(members, typeof(string), new[] { "name", "title", "label", "displayname", "waypointname", "text" }, n => n.Contains("name"));
            visibleMember = Pick(members, typeof(bool), new[] { "visible", "isvisible", "isshown", "shown", "show", "showonhud", "visibility" },
                n => (n.Contains("visib") || n.Contains("show")) && !n.Contains("global"));
            if (visibleMember == null)
            {
                visibleMember = Pick(members, typeof(bool), new[] { "hidden", "ishidden", "hide" }, n => n.Contains("hid") && !n.Contains("global"));
                visibleInverted = visibleMember != null;
            }
            idMember = members.FirstOrDefault(m => Reflect.IsInteger(Reflect.TypeOf(m)) && IdNames.Contains(Clean(m.Name)))
                ?? members.FirstOrDefault(m => Reflect.IsInteger(Reflect.TypeOf(m)) && Clean(m.Name).EndsWith("id") && !NotId(Clean(m.Name)));
            positionMember = members.FirstOrDefault(m => IsVector(Reflect.TypeOf(m)) && (Clean(m.Name).Contains("pos") || Clean(m.Name).Contains("location") || Clean(m.Name).Contains("coord")))
                ?? members.FirstOrDefault(m => IsVector(Reflect.TypeOf(m)));
            colorMember = members.FirstOrDefault(m => Reflect.TypeOf(m) == typeof(Color) || Reflect.TypeOf(m) == typeof(Color32));
            Type scopeType = game?.GetType("WaypointScope");
            scopeMember = scopeType != null ? members.FirstOrDefault(m => Reflect.TypeOf(m) == scopeType) : null;

            setters = Setter.FindAll(this, waypointType, characterType, sharedType);
            SetterIndex = preferredSetter >= 0 && preferredSetter < setters.Count ? preferredSetter : 0;
            Description = $"Waypoint: name={N(nameMember)} visible={(visibleInverted ? "!" : "")}{N(visibleMember)} id={N(idMember)} position={N(positionMember)} "
                + $"color={N(colorMember)} scope={N(scopeMember)}; shared system={(sharedSingleton != null ? sharedType.Name + "." + sharedSingleton.Name : "not found")}; "
                + $"show/hide: {setters.Count} candidates, using {(Current?.Describe() ?? "none")}";
        }

        public static WaypointApi Create(int preferredSetter)
        {
            try
            {
                return new WaypointApi(preferredSetter);
            }
            catch (Exception e)
            {
                Plugin.Warn("waypoint api: " + e);
                return null;
            }
        }

        public Setter Current => SetterIndex < setters.Count ? setters[SetterIndex] : null;

        public void NextSetter()
        {
            if (setters.Count > 0)
            {
                SetterIndex = (SetterIndex + 1) % setters.Count;
                Plugin.Log("show/hide now via " + Current.Describe());
            }
        }

        private static readonly HashSet<string> IdNames = new HashSet<string> { "id", "waypointid", "uid", "uniqueid", "identifier", "hash", "waypointhash", "guid", "key" };

        private static bool NotId(string n) => n.Contains("color") || n.Contains("icon") || n.Contains("type") || n.Contains("owner") || n.Contains("character") || n.Contains("user") || n.Contains("player");

        private static string Clean(string name) => name.ToLowerInvariant().TrimStart('_', 'm').Replace("<", "").Replace(">k__backingfield", "");

        private static string N(MemberInfo m) => m?.Name ?? "-";

        private static bool IsVector(Type t) => t == typeof(Vector3) || t == typeof(Vector3Int) || t.Name.StartsWith("Vector3", StringComparison.Ordinal) || t.Name == "double3" || t.Name == "int3";

        private static MemberInfo Pick(List<MemberInfo> members, Type type, string[] exact, Func<string, bool> loose)
        {
            List<MemberInfo> typed = members.Where(m => Reflect.TypeOf(m) == type).ToList();
            foreach (string name in exact)
            {
                MemberInfo m = typed.FirstOrDefault(x => Clean(x.Name) == name || Clean(x.Name) == "is" + name);
                if (m != null)
                {
                    return m;
                }
            }
            return typed.FirstOrDefault(x => loose(Clean(x.Name)));
        }

        // ---------- Reading ----------

        public object ClientCharacter()
        {
            MethodInfo m = AccessTools.Method("GameRoot:getClientCharacter");
            return m != null && m.IsStatic && m.GetParameters().Length == 0 ? m.Invoke(null, null) : null;
        }

        public object SharedSystem() => sharedSingleton != null ? Reflect.Value(sharedSingleton, null) : null;

        /// <summary>All waypoints of the local player and the shared ones.</summary>
        public List<GameWaypoint> Read()
        {
            var result = new List<GameWaypoint>();
            if (waypointType == null)
            {
                return result;
            }
            var seen = new HashSet<object>(ReferenceComparer.Instance);
            Collect(ClientCharacter(), false, result, seen);
            Collect(SharedSystem(), true, result, seen);
            return result;
        }

        private void Collect(object holder, bool shared, List<GameWaypoint> result, HashSet<object> seen)
        {
            if (holder == null)
            {
                return;
            }
            foreach (MemberInfo m in ListMembers(holder.GetType()))
            {
                if (!(Reflect.Value(m, holder) is IEnumerable items) || items is string)
                {
                    continue;
                }
                int index = 0;
                foreach (object raw in items)
                {
                    object item = raw;
                    if (item != null && !waypointType.IsInstanceOfType(item) && item.GetType().IsGenericType && item.GetType().GetGenericTypeDefinition() == typeof(KeyValuePair<,>))
                    {
                        item = item.GetType().GetProperty("Value")?.GetValue(item);
                    }
                    if (item != null && waypointType.IsInstanceOfType(item) && seen.Add(item))
                    {
                        result.Add(Describe(item, shared, index));
                    }
                    index++;
                }
            }
        }

        /// <summary>Members of a holder type that can hold waypoints (arrays, lists, dictionaries of Waypoint).</summary>
        private List<MemberInfo> ListMembers(Type holder)
        {
            if (!listMembers.TryGetValue(holder, out List<MemberInfo> list))
            {
                list = Reflect.Members(holder).Where(m =>
                {
                    Type t = Reflect.TypeOf(m);
                    return (t.IsArray && waypointType.IsAssignableFrom(t.GetElementType()))
                        || (t.IsGenericType && typeof(IEnumerable).IsAssignableFrom(t) && t.GetGenericArguments().Any(a => waypointType.IsAssignableFrom(a)));
                }).ToList();
                listMembers[holder] = list;
                Plugin.Log($"waypoint lists on {holder.Name}: {(list.Count == 0 ? "none" : string.Join(", ", list.Select(x => x.Name)))}");
            }
            return list;
        }

        private GameWaypoint Describe(object obj, bool shared, int index)
        {
            var w = new GameWaypoint { Obj = obj, Shared = shared, Index = index };
            w.Name = (nameMember != null ? Reflect.Value(nameMember, obj) as string : null) ?? "?";
            w.Id = idMember != null ? Reflect.Value(idMember, obj) : null;
            w.Position = positionMember != null ? Reflect.Value(positionMember, obj) : null;
            w.Scope = scopeMember != null ? Reflect.Value(scopeMember, obj) : null;
            object c = colorMember != null ? Reflect.Value(colorMember, obj) : null;
            w.Color = c is Color col ? col : c is Color32 c32 ? (Color)c32 : (Color?)null;
            string prefix = shared ? "s:" : "p:";
            w.Key = w.Id != null ? prefix + "id:" + Convert.ToString(w.Id, CultureInfo.InvariantCulture)
                : w.Position != null ? prefix + "pos:" + FormatPosition(w.Position)
                : prefix + "name:" + w.Name;
            if (visibleMember != null && Reflect.Value(visibleMember, obj) is bool v)
            {
                w.Visible = visibleInverted ? !v : v;
            }
            else
            {
                w.Visible = !ownState.TryGetValue(w.Key, out bool own) || own;
            }
            return w;
        }

        private static string FormatPosition(object p)
        {
            if (p is Vector3 v)
            {
                return string.Format(CultureInfo.InvariantCulture, "{0:F1},{1:F1},{2:F1}", v.x, v.y, v.z);
            }
            var parts = new List<string>();
            foreach (string axis in new[] { "x", "y", "z" })
            {
                object a = (object)p.GetType().GetField(axis)?.GetValue(p) ?? p.GetType().GetProperty(axis)?.GetValue(p);
                if (a is IFormattable f)
                {
                    parts.Add(a is float || a is double ? f.ToString("F1", CultureInfo.InvariantCulture) : f.ToString(null, CultureInfo.InvariantCulture));
                }
            }
            return parts.Count == 3 ? string.Join(",", parts) : p.ToString();
        }

        // ---------- Showing / hiding ----------

        /// <summary>Shows or hides one waypoint with the current method. Returns an error text or null.</summary>
        public string SetVisible(GameWaypoint w, bool visible)
        {
            Setter s = Current;
            if (s == null)
            {
                return "no way to show/hide waypoints found";
            }
            try
            {
                s.Apply(this, w, visible);
                if (visibleMember == null)
                {
                    ownState[w.Key] = visible;
                }
                return null;
            }
            catch (Exception e)
            {
                Exception inner = e is TargetInvocationException t && t.InnerException != null ? t.InnerException : e;
                Plugin.Warn($"show/hide via {s.Describe()} failed: {inner}");
                return inner.Message;
            }
        }

        internal bool VisibleInverted => visibleInverted;
        internal MemberInfo VisibleMember => visibleMember;

        /// <summary>
        /// One way to show/hide a waypoint: a lockstep event handed to GameRoot.addLockstepEvent, a method, or writing
        /// the flag. Parameters are filled by their names and types; a constructor or method with a parameter that
        /// cannot be filled is not used. Without a bool parameter it is a toggle and only sent when the state differs.
        /// </summary>
        internal sealed class Setter
        {
            private readonly MethodBase target;
            private readonly Func<GameWaypoint, bool, object>[] args;
            private readonly MethodInfo addEvent;
            private readonly Func<WaypointApi, GameWaypoint, object> instance;
            private readonly bool toggle;
            private readonly MemberInfo direct;
            public int Score;

            private Setter(MethodBase target, Func<GameWaypoint, bool, object>[] args, MethodInfo addEvent, Func<WaypointApi, GameWaypoint, object> instance, bool toggle, MemberInfo direct, int score)
            {
                this.target = target;
                this.args = args;
                this.addEvent = addEvent;
                this.instance = instance;
                this.toggle = toggle;
                this.direct = direct;
                Score = score;
            }

            public string Describe() => direct != null ? $"write {direct.DeclaringType?.Name}.{direct.Name} (local only)"
                : (addEvent != null ? "event " : "") + Reflect.Sig(target) + (toggle ? " (toggle)" : "");

            public void Apply(WaypointApi api, GameWaypoint w, bool visible)
            {
                if (direct != null)
                {
                    bool value = api.VisibleInverted ? !visible : visible;
                    if (direct is FieldInfo f) f.SetValue(w.Obj, value); else ((PropertyInfo)direct).SetValue(w.Obj, value);
                    return;
                }
                if (toggle && w.Visible == visible)
                {
                    return;
                }
                object[] values = args.Select(a => a(w, visible)).ToArray();
                if (target is ConstructorInfo ctor)
                {
                    addEvent.Invoke(null, new[] { ctor.Invoke(values) });
                }
                else
                {
                    var m = (MethodInfo)target;
                    object self = m.IsStatic ? null : instance(api, w);
                    if (!m.IsStatic && self == null)
                    {
                        throw new InvalidOperationException("no object for " + m.Name);
                    }
                    m.Invoke(self, values);
                }
            }

            private static bool Forbidden(string name)
            {
                string n = name.ToLowerInvariant();
                return n.Contains("global") || n.Contains("remove") || n.Contains("delete") || n.Contains("add") || n.Contains("edit")
                    || n.Contains("rename") || n.Contains("teleport") || n.Contains("debug") || n.Contains("cheat")
                    || n.Contains("frame") || n.Contains("menu") || n.Contains("dialog") || n.Contains("open") || n.Contains("window") || n.Contains("popup");
            }

            private static bool VisibilityName(string name)
            {
                string n = name.ToLowerInvariant();
                return n.Contains("visib") || n.Contains("toggle") || n.Contains("hide") || n.Contains("show") || n.Contains("hidden");
            }

            public static List<Setter> FindAll(WaypointApi api, Type waypoint, Type character, Type shared)
            {
                var found = new List<Setter>();
                MethodInfo addEvent = AccessTools.TypeByName("GameRoot")?.GetMethods(BindingFlags.Public | BindingFlags.Static)
                    .FirstOrDefault(m => m.Name == "addLockstepEvent" && m.GetParameters().Length == 1 && !m.IsGenericMethod);
                if (addEvent != null)
                {
                    Type eventBase = addEvent.GetParameters()[0].ParameterType;
                    foreach (Type t in Reflect.Types(waypoint.Assembly))
                    {
                        if (t.IsAbstract || !eventBase.IsAssignableFrom(t) || t.Name.IndexOf("waypoint", StringComparison.OrdinalIgnoreCase) < 0 || !VisibilityName(t.Name) || Forbidden(t.Name))
                        {
                            continue;
                        }
                        foreach (ConstructorInfo c in t.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
                        {
                            var a = Fill(c.GetParameters(), waypoint, out bool hasBool, out bool hasWaypoint);
                            if (a != null && hasWaypoint)
                            {
                                found.Add(new Setter(c, a, addEvent, null, !hasBool, null, 100 + (t.Name.Contains("Toggle") ? 5 : 0)));
                            }
                        }
                    }
                }
                void Methods(Type holder, Func<WaypointApi, GameWaypoint, object> self, int score)
                {
                    if (holder == null)
                    {
                        return;
                    }
                    foreach (MethodInfo m in holder.GetMethods(Reflect.All))
                    {
                        string n = m.Name.ToLowerInvariant();
                        if (m.IsGenericMethod || m.IsSpecialName || m.IsAbstract || !VisibilityName(m.Name) || Forbidden(m.Name)
                            || n.StartsWith("get") || n.StartsWith("is") || n.StartsWith("has") || n.StartsWith("on") || n.StartsWith("<")
                            || (holder != waypoint && !n.Contains("waypoint")))
                        {
                            continue;
                        }
                        var a = Fill(m.GetParameters(), waypoint, out bool hasBool, out bool hasWaypoint);
                        if (a != null && (hasWaypoint || holder == waypoint) && (m.ReturnType == typeof(void) || m.ReturnType == typeof(bool)))
                        {
                            found.Add(new Setter(m, a, null, self, !hasBool, null, score + (hasBool ? 5 : 0)));
                        }
                    }
                }
                Methods(character, (x, w) => x.ClientCharacter(), 60);
                Methods(shared, (x, w) => x.SharedSystem(), 55);
                Methods(waypoint, (x, w) => w.Obj, 50);
                MemberInfo v = api.VisibleMember;
                if (v is FieldInfo || (v is PropertyInfo p && p.GetSetMethod(true) != null))
                {
                    found.Add(new Setter(null, null, null, null, false, v, 0));
                }
                return found.OrderByDescending(s => s.Score).ThenBy(s => s.Describe(), StringComparer.Ordinal).ToList();
            }

            /// <summary>Values for each parameter from the waypoint; null when one cannot be filled safely.</summary>
            private static Func<GameWaypoint, bool, object>[] Fill(ParameterInfo[] ps, Type waypoint, out bool hasBool, out bool hasWaypoint)
            {
                hasBool = false;
                hasWaypoint = false;
                var result = new Func<GameWaypoint, bool, object>[ps.Length];
                for (int i = 0; i < ps.Length; i++)
                {
                    ParameterInfo p = ps[i];
                    string n = (p.Name ?? "").ToLowerInvariant();
                    Type t = p.ParameterType;
                    bool player = n.Contains("character") || n.Contains("user") || n.Contains("player") || n.Contains("client") || n.Contains("owner");
                    if (waypoint.IsAssignableFrom(t))
                    {
                        result[i] = (w, v) => w.Obj;
                        hasWaypoint = true;
                    }
                    else if (t == typeof(ulong) && player)
                    {
                        result[i] = (w, v) => LocalPlayer.Hash();
                    }
                    else if (Reflect.IsInteger(t) && (n.Contains("index") || n.Contains("idx")))
                    {
                        Type tt = t;
                        result[i] = (w, v) => Convert.ChangeType(w.Index, tt, CultureInfo.InvariantCulture);
                        hasWaypoint = true;
                    }
                    else if (Reflect.IsInteger(t) && !player && (n.Contains("waypoint") || n.Contains("id") || n.Contains("hash") || n == "key"))
                    {
                        Type tt = t;
                        result[i] = (w, v) => w.Id != null ? Convert.ChangeType(w.Id, tt, CultureInfo.InvariantCulture) : throw new InvalidOperationException("waypoint has no id");
                        hasWaypoint = true;
                    }
                    else if (t == typeof(bool) && (n.Contains("hid") || n.Contains("hide")))
                    {
                        result[i] = (w, v) => !v;
                        hasBool = true;
                    }
                    else if (t == typeof(bool) && (n.Contains("visib") || n.Contains("show") || n.Contains("state") || n.Contains("value") || n.Contains("enable") || n == "b" || n == "flag" || n == "on"))
                    {
                        result[i] = (w, v) => v;
                        hasBool = true;
                    }
                    else if (t.IsEnum && t.Name == "WaypointScope")
                    {
                        Type tt = t;
                        result[i] = (w, v) => w.Scope ?? ScopeFor(tt, w.Shared);
                    }
                    else if (t == typeof(string) && n.Contains("name"))
                    {
                        result[i] = (w, v) => w.Name;
                        hasWaypoint = true;
                    }
                    else if (IsVector(t) && (n.Contains("pos") || n.Contains("location")))
                    {
                        result[i] = (w, v) => w.Position != null && t.IsInstanceOfType(w.Position) ? w.Position : throw new InvalidOperationException("waypoint has no position");
                        hasWaypoint = true;
                    }
                    else if (p.HasDefaultValue)
                    {
                        object d = p.DefaultValue;
                        result[i] = (w, v) => d;
                    }
                    else
                    {
                        return null;
                    }
                }
                return result;
            }

            private static object ScopeFor(Type scope, bool shared)
            {
                foreach (string name in Enum.GetNames(scope))
                {
                    string n = name.ToLowerInvariant();
                    if (shared ? n.Contains("shar") || n.Contains("global") || n.Contains("public") : n.Contains("priv") || n.Contains("personal") || n.Contains("local") || n.Contains("player"))
                    {
                        return Enum.Parse(scope, name);
                    }
                }
                return Enum.GetValues(scope).GetValue(0);
            }
        }
    }

    /// <summary>The local player, for lockstep events that carry who sent them.</summary>
    internal static class LocalPlayer
    {
        public static ulong Hash()
        {
            Type root = AccessTools.TypeByName("GameRoot") ?? throw new InvalidOperationException("GameRoot not found");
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
                    MemberInfo m = (MemberInfo)AccessTools.Field(character.GetType(), name) ?? AccessTools.Property(character.GetType(), name);
                    if (m != null && Reflect.Value(m, character) is ulong h)
                    {
                        return h;
                    }
                }
            }
            throw new InvalidOperationException("local player hash not found");
        }
    }

    internal sealed class ReferenceComparer : IEqualityComparer<object>
    {
        public static readonly ReferenceComparer Instance = new ReferenceComparer();
        public new bool Equals(object a, object b) => ReferenceEquals(a, b);
        public int GetHashCode(object o) => System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(o);
    }

    internal static class Reflect
    {
        public const BindingFlags All = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static | BindingFlags.Instance | BindingFlags.DeclaredOnly;
        private const BindingFlags Instance = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;

        public static bool IsInteger(Type t) =>
            t == typeof(int) || t == typeof(uint) || t == typeof(long) || t == typeof(ulong) || t == typeof(short) || t == typeof(ushort);

        public static Type TypeOf(MemberInfo m) => m is FieldInfo f ? f.FieldType : ((PropertyInfo)m).PropertyType;

        /// <summary>Instance fields and readable properties without index, of the type and its base types.</summary>
        public static IEnumerable<MemberInfo> Members(Type t)
        {
            for (Type x = t; x != null && x != typeof(object) && x != typeof(MonoBehaviour) && x != typeof(UnityEngine.Object); x = x.BaseType)
            {
                foreach (FieldInfo f in x.GetFields(Instance | BindingFlags.DeclaredOnly))
                {
                    yield return f;
                }
                foreach (PropertyInfo p in x.GetProperties(Instance | BindingFlags.DeclaredOnly))
                {
                    if (p.GetIndexParameters().Length == 0 && p.GetGetMethod(true) != null)
                    {
                        yield return p;
                    }
                }
            }
        }

        public static object Value(MemberInfo m, object obj)
        {
            try
            {
                return m is FieldInfo f ? f.GetValue(obj) : ((PropertyInfo)m).GetValue(obj);
            }
            catch (Exception)
            {
                return null;
            }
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

        public static string Sig(MethodBase m)
        {
            if (m == null)
            {
                return "-";
            }
            string name = m is ConstructorInfo ? m.DeclaringType?.FullName : $"{m.DeclaringType?.Name}.{m.Name}";
            return $"{name}({string.Join(", ", m.GetParameters().Select(p => p.ParameterType.Name + " " + p.Name))})";
        }
    }

    /// <summary>
    /// Writes what the mod sees of the game's waypoint code to a file, so a game update or a wrong pick can be fixed
    /// from one file: every type with "Waypoint" or "MapFrame" in its name and the waypoint members of Character, with
    /// fields, constructors and methods. Names, signatures and the waypoint names/flags the mod reads.
    /// </summary>
    internal static class Diagnose
    {
        public static string Write(WaypointApi api, List<GameWaypoint> waypoints)
        {
            var sb = new StringBuilder();
            sb.AppendLine("Waypoint Folders diagnose, game " + GameVersion.Get() + ", " + DateTime.Now.ToString("yyyy-MM-dd HH:mm"));
            sb.AppendLine(api?.Description ?? "api not created");
            sb.AppendLine("map open: " + MapState.Describe());
            foreach (GameWaypoint w in waypoints ?? new List<GameWaypoint>())
            {
                sb.AppendLine($"waypoint {w.Key} \"{w.Name}\" visible={w.Visible} shared={w.Shared} index={w.Index} scope={w.Scope}");
            }
            Assembly game = AccessTools.TypeByName("GameRoot")?.Assembly;
            if (game != null)
            {
                foreach (Type t in Reflect.Types(game).Where(t => t.Name.IndexOf("Waypoint", StringComparison.OrdinalIgnoreCase) >= 0 || t.Name == "MapFrame" || t.Name == "UIFrame")
                    .OrderBy(t => t.FullName, StringComparer.Ordinal))
                {
                    DumpType(sb, t, null);
                }
                Type character = game.GetType("Character");
                if (character != null)
                {
                    DumpType(sb, character, "waypoint");
                }
            }
            Type root = AccessTools.TypeByName("GameRoot");
            if (root != null)
            {
                sb.AppendLine("== GameRoot (lockstep/client)");
                foreach (MethodInfo m in root.GetMethods(Reflect.All).Where(m => m.Name.IndexOf("lockstep", StringComparison.OrdinalIgnoreCase) >= 0 || m.Name.IndexOf("client", StringComparison.OrdinalIgnoreCase) >= 0))
                {
                    sb.AppendLine("  " + (m.IsStatic ? "static " : "") + Reflect.Sig(m));
                }
            }
            string file = Path.Combine(Application.persistentDataPath, Plugin.Name, "diagnose.txt");
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, sb.ToString());
            Plugin.Log("diagnose written to " + file);
            return file;
        }

        private static void DumpType(StringBuilder sb, Type t, string filter)
        {
            bool Keep(string n) => filter == null || n.IndexOf(filter, StringComparison.OrdinalIgnoreCase) >= 0;
            sb.AppendLine($"== {t.FullName} : {t.BaseType?.Name}" + (filter != null ? $" (only '{filter}')" : ""));
            foreach (FieldInfo f in t.GetFields(Reflect.All).Where(f => Keep(f.Name) || Keep(f.FieldType.Name)))
            {
                sb.AppendLine($"  field {(f.IsStatic ? "static " : "")}{f.FieldType} {f.Name}");
            }
            foreach (PropertyInfo p in t.GetProperties(Reflect.All).Where(p => Keep(p.Name) || Keep(p.PropertyType.Name)))
            {
                sb.AppendLine($"  prop {p.PropertyType} {p.Name}");
            }
            if (filter == null)
            {
                foreach (ConstructorInfo c in t.GetConstructors(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance))
                {
                    sb.AppendLine("  " + Reflect.Sig(c));
                }
            }
            foreach (MethodInfo m in t.GetMethods(Reflect.All).Where(m => !m.IsSpecialName && (Keep(m.Name) || m.GetParameters().Any(p => Keep(p.ParameterType.Name)))))
            {
                sb.AppendLine("  " + (m.IsStatic ? "static " : "") + m.ReturnType.Name + " " + Reflect.Sig(m));
            }
        }
    }
}
