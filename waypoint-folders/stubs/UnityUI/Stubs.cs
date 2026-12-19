// Stand-ins (names and the members the mod uses only) for UnityEngine.UI. Nothing here runs in the game.
using UnityEngine.Events;

namespace UnityEngine.EventSystems
{
    public class UIBehaviour : MonoBehaviour { }

    public class EventSystem : UIBehaviour
    {
        public static EventSystem current { get; set; }
        public void SetSelectedGameObject(GameObject selected) { }
    }
}

namespace UnityEngine.UI
{
    public class Graphic : EventSystems.UIBehaviour
    {
        public virtual Color color { get; set; }
        public bool raycastTarget { get; set; }
    }

    public class MaskableGraphic : Graphic { }

    public class Image : MaskableGraphic
    {
        public Sprite sprite { get; set; }
    }

    public class Selectable : EventSystems.UIBehaviour
    {
        public bool interactable { get; set; }
        public virtual void Select() { }
    }

    public class Button : Selectable
    {
        public class ButtonClickedEvent : UnityEvent { }
        public ButtonClickedEvent onClick { get; set; }
    }

    public class Toggle : Selectable
    {
        public bool isOn { get; set; }
    }

    public class LayoutElement : EventSystems.UIBehaviour
    {
        public virtual float minHeight { get; set; }
        public virtual float preferredHeight { get; set; }
    }

    public abstract class LayoutGroup : EventSystems.UIBehaviour
    {
        public RectOffset padding { get; set; }
    }

    public abstract class HorizontalOrVerticalLayoutGroup : LayoutGroup { }

    public class HorizontalLayoutGroup : HorizontalOrVerticalLayoutGroup { }

    public class VerticalLayoutGroup : HorizontalOrVerticalLayoutGroup { }

    public class ScrollRect : EventSystems.UIBehaviour
    {
        public RectTransform content { get; set; }
        public RectTransform viewport { get; set; }
        public float verticalNormalizedPosition { get; set; }
        public void StopMovement() { }
    }

    public static class LayoutRebuilder
    {
        public static void MarkLayoutForRebuild(RectTransform rect) { }
    }
}
