package archmage.bridge;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.InstanceCreator;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.ToNumberPolicy;
import com.google.gson.TypeAdapter;
import com.google.gson.TypeAdapterFactory;
import com.google.gson.reflect.TypeToken;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import com.google.gson.stream.JsonWriter;
import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import mage.choices.Choice;
import mage.remote.Connection;

/**
 * Shared JSON codec. Engine view objects (GameView, TableView, ...) are serialized reflectively as-is,
 * so the UI sees exactly the data the server sent.
 */
public final class Json {

    /**
     * Engine Map subclasses that carry their own fields (ExileView/MutateView extend CardsView with name and id). A
     * plain map encoding would silently drop those fields, so they go out as an object of their declared fields
     * followed by {@code cards}: the map's entries ({@code {name, id, cards}} for those two). Only engine classes
     * ({@code mage.*}): library maps such as Gson's own LinkedTreeMap have internal fields.
     */
    private static final TypeAdapterFactory MAP_WITH_FIELDS = new TypeAdapterFactory() {
        @Override
        public <T> TypeAdapter<T> create(Gson gson, TypeToken<T> type) {
            if (!Map.class.isAssignableFrom(type.getRawType())) {
                return null;
            }
            List<Field> fields = declaredFields(type.getRawType());
            if (fields.isEmpty()) {
                return null;
            }
            TypeAdapter<T> delegate = gson.getDelegateAdapter(this, type);
            TypeAdapter<JsonElement> tree = gson.getAdapter(JsonElement.class);
            return new TypeAdapter<T>() {
                @Override
                public void write(JsonWriter out, T value) throws IOException {
                    if (value == null) {
                        out.nullValue();
                        return;
                    }
                    JsonObject object = new JsonObject();
                    for (Field field : fields) {
                        try {
                            object.add(field.getName(), gson.toJsonTree(field.get(value)));
                        } catch (IllegalAccessException e) {
                            throw new IOException("cannot read " + field, e);
                        }
                    }
                    object.add("cards", gson.toJsonTree(new LinkedHashMap<>((Map<?, ?>) value)));
                    tree.write(out, object);
                }

                @Override
                public T read(JsonReader in) throws IOException {
                    return delegate.read(in);
                }
            };
        }
    };

    /** the instance fields declared by an engine class and its engine superclasses, superclass first */
    private static List<Field> declaredFields(Class<?> type) {
        List<Field> fields = new ArrayList<>();
        for (Class<?> c = type; c != null && c.getName().startsWith("mage."); c = c.getSuperclass()) {
            List<Field> own = new ArrayList<>();
            for (Field field : c.getDeclaredFields()) {
                int modifiers = field.getModifiers();
                if (!Modifier.isStatic(modifiers) && !Modifier.isTransient(modifiers) && !field.isSynthetic()) {
                    field.setAccessible(true);
                    own.add(field);
                }
            }
            fields.addAll(0, own);
        }
        return fields;
    }

    /**
     * JS objects iterate integer-like keys in ascending order, not insertion order, so a Choice's ordered
     * keyChoices map (keys are often "1", "2", ...) would be shown in the wrong order. Choices therefore also
     * carry {@code keyChoicesOrder}: the keys exactly as the server ordered them.
     */
    private static final TypeAdapterFactory CHOICE_KEY_ORDER = new TypeAdapterFactory() {
        @Override
        public <T> TypeAdapter<T> create(Gson gson, TypeToken<T> type) {
            if (!Choice.class.isAssignableFrom(type.getRawType())) {
                return null;
            }
            TypeAdapter<T> delegate = gson.getDelegateAdapter(this, type);
            return new TypeAdapter<T>() {
                @Override
                public void write(JsonWriter out, T value) throws IOException {
                    JsonElement tree = delegate.toJsonTree(value);
                    if (value != null && tree.isJsonObject()) {
                        Map<String, String> keyChoices = ((Choice) value).getKeyChoices();
                        JsonArray order = new JsonArray();
                        if (keyChoices != null) {
                            keyChoices.keySet().forEach(order::add);
                        }
                        tree.getAsJsonObject().add("keyChoicesOrder", order);
                    }
                    gson.toJson(tree, out);
                }

                @Override
                public T read(JsonReader in) throws IOException {
                    return delegate.read(in);
                }
            };
        }
    };

    /**
     * Dates go out as ISO-8601 instants in UTC ("2026-12-08T13:04:00Z"). Gson's default is a zone-less, locale-shaped
     * local time ("Dec 8, 2026, 1:04:00 PM", with a narrow no-break space on newer JDKs), which a browser in another
     * time zone than the bridge reads hours off, and some browsers cannot read at all. Epoch milliseconds are
     * accepted on the way in as well.
     */
    private static final TypeAdapter<Date> ISO_DATE = new TypeAdapter<Date>() {
        @Override
        public void write(JsonWriter out, Date value) throws IOException {
            out.value(value.toInstant().toString());
        }

        @Override
        public Date read(JsonReader in) throws IOException {
            if (in.peek() == JsonToken.NUMBER) {
                return new Date(in.nextLong());
            }
            String text = in.nextString();
            try {
                return Date.from(Instant.parse(text));
            } catch (DateTimeParseException e) {
                throw new IOException("not an ISO-8601 instant: " + text, e);
            }
        }
    }.nullSafe();

    public static final Gson GSON = new GsonBuilder()
            .serializeNulls()
            .enableComplexMapKeySerialization()
            .serializeSpecialFloatingPointValues()
            .setObjectToNumberStrategy(ToNumberPolicy.LONG_OR_DOUBLE)
            .disableHtmlEscaping()
            .registerTypeAdapterFactory(CHOICE_KEY_ORDER)
            .registerTypeAdapterFactory(MAP_WITH_FIELDS)
            .registerTypeAdapter(Date.class, ISO_DATE)
            // Connection keeps its constructor defaults (transport parameters, socket timeout) for fields the UI omits
            .registerTypeAdapter(Connection.class, (InstanceCreator<Connection>) type -> new Connection())
            .create();

    private Json() {
    }
}
